// Conversion signal for Google Tag Manager (GTM-5CRNVB7V), which forwards it to Google Ads and the Meta Pixel.
// The event carries only: the reservation id (a random "R-<uuid>"), the number of guests, value 1 and EUR.
// Never a name, email, phone number, date or free text. Nothing here loads a tracking script;
// GTM itself loads only after cookie consent (components/analytics.tsx).
//
// Timing: pushed exactly once per reservation, and only after the API confirmed the booking.
// If GTM has not been loaded yet (no consent so far), the event waits in this page instead of in the dataLayer:
// otherwise GTM would later replay it before the consent update and the Ads/Meta tags would see "denied".
// When the visitor accepts on the confirmation screen, flushPendingConversions() pushes it right after the update.
// When the visitor declines, it is never sent.
// Dedupe: per page (memory) and, once consent is given, per browser tab (sessionStorage), so a reload or the
// back button can never send the same reservation_id twice. Google Ads (transaction ID) and Meta (eventID)
// also dedupe on reservation_id.
const RESERVATION_ID = /^R-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const TRACKED_STORAGE_KEY = 'bailamos-tracked-reservations';
export const MAX_GUESTS = 100;
const MAX_REMEMBERED = 20;

type Pending = { id: string; guests: number | null };
export type ReservationEvent = { event: 'reservation_success'; reservation_id: string; guests?: number; value: 1; currency: 'EUR' };
export type TrackingWindow = {
  dataLayer?: unknown[];
  sessionStorage?: Pick<Storage, 'getItem' | 'setItem'>;
  __bailamosTrackedReservations?: string[];
  __bailamosPendingConversions?: Pending[];
  __bailamosTagsReady?: boolean;
};

const browserWindow = () => (typeof window === 'undefined' ? undefined : (window as unknown as TrackingWindow));

// The reservation id from a reservation API answer, only when the request really succeeded.
export function successfulReservationId(ok: boolean, result: unknown): string | null {
  if (!ok || !result || typeof result !== 'object') return null;
  const r = result as { ok?: unknown; error?: unknown; reservation?: { id?: unknown } };
  if (r.ok !== true || r.error) return null;
  const id = r.reservation?.id;
  return typeof id === 'string' && RESERVATION_ID.test(id) ? id : null;
}

// A whole number of guests (1–100), otherwise null (then the field is left out).
export function cleanGuests(value: unknown): number | null {
  const n = typeof value === 'string' && /^\d{1,3}$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_GUESTS ? n : null;
}

// The exact object pushed to the dataLayer. Only allowlisted, validated fields.
export function reservationEvent(id: string, guests: number | null): ReservationEvent {
  return guests === null
    ? { event: 'reservation_success', reservation_id: id, value: 1, currency: 'EUR' }
    : { event: 'reservation_success', reservation_id: id, guests, value: 1, currency: 'EUR' };
}

function remembered(target: TrackingWindow): string[] {
  try {
    const list = JSON.parse(target.sessionStorage?.getItem(TRACKED_STORAGE_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && RESERVATION_ID.test(x)) : [];
  } catch { return []; }
}

// Only called after consent (tags ready): storing the id is then covered by the visitor's choice.
function remember(target: TrackingWindow, id: string) {
  try { target.sessionStorage?.setItem(TRACKED_STORAGE_KEY, JSON.stringify([...remembered(target), id].slice(-MAX_REMEMBERED))); } catch { /* storage blocked: memory dedupe still applies */ }
}

function push(target: TrackingWindow, item: Pending) {
  if (remembered(target).includes(item.id)) return false;
  target.dataLayer = target.dataLayer || [];
  target.dataLayer.push(reservationEvent(item.id, item.guests));
  remember(target, item.id);
  return true;
}

// Records `reservation_success` once per reservation. A retried request returns the same reservation
// (idempotency key), so the id is remembered and a second call is ignored.
// Returns true when this call counted the reservation (pushed now or queued until consent).
export function trackReservationSuccess(id: string | null, guests?: unknown, target: TrackingWindow | undefined = browserWindow()) {
  if (!target || !id || !RESERVATION_ID.test(id)) return false;
  const tracked = (target.__bailamosTrackedReservations ||= []);
  if (tracked.includes(id) || remembered(target).includes(id)) return false;
  tracked.push(id);
  const item = { id, guests: cleanGuests(guests) };
  if (target.__bailamosTagsReady) return push(target, item);
  (target.__bailamosPendingConversions ||= []).push(item);
  return true;
}

// Called by the consent banner after the consent update, when GTM is (being) loaded.
// From then on new reservations are pushed directly. Returns how many waiting events were pushed.
export function flushPendingConversions(target: TrackingWindow | undefined = browserWindow()) {
  if (!target) return 0;
  target.__bailamosTagsReady = true;
  const pending = target.__bailamosPendingConversions || [];
  target.__bailamosPendingConversions = [];
  return pending.filter((item) => push(target, item)).length;
}
