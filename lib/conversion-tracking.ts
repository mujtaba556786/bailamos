// Conversion signal for Google Tag Manager (GTM-5CRNVB7V), which forwards it to Google Ads (and Meta).
// Only the reservation id is sent: a random "R-<uuid>" with no name, email, phone, date or guest count.
// Nothing here loads a tracking script; GTM itself loads only after cookie consent (components/analytics.tsx).
//
// Timing: the event is pushed exactly once per reservation, and only after the API confirmed the booking.
// If GTM has not been loaded yet (no consent so far), the id waits in this page instead of in the dataLayer:
// otherwise GTM would later replay it before the consent update and the Ads tag would see "denied".
// When the visitor accepts on the confirmation screen, flushPendingConversions() pushes it right after the update.
// When the visitor declines, it is never sent.
const RESERVATION_ID = /^R-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type TrackingWindow = {
  dataLayer?: unknown[];
  __bailamosTrackedReservations?: string[];
  __bailamosPendingConversions?: string[];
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

function push(target: TrackingWindow, id: string) {
  target.dataLayer = target.dataLayer || [];
  target.dataLayer.push({ event: 'reservation_success', reservation_id: String(id) });
}

// Records `reservation_success` once per reservation. A retried request returns the same reservation
// (idempotency key), so the id is remembered for this page and a second call is ignored.
// Returns true when this call counted the reservation (pushed now or queued until consent).
export function trackReservationSuccess(id: string | null, target: TrackingWindow | undefined = browserWindow()) {
  if (!target || !id || !RESERVATION_ID.test(id)) return false;
  const tracked = (target.__bailamosTrackedReservations ||= []);
  if (tracked.includes(id)) return false;
  tracked.push(id);
  if (target.__bailamosTagsReady) push(target, id);
  else (target.__bailamosPendingConversions ||= []).push(id);
  return true;
}

// Called by the consent banner after the consent update, when GTM is (being) loaded.
// From then on new reservations are pushed directly. Returns how many waiting events were pushed.
export function flushPendingConversions(target: TrackingWindow | undefined = browserWindow()) {
  if (!target) return 0;
  target.__bailamosTagsReady = true;
  const pending = target.__bailamosPendingConversions || [];
  target.__bailamosPendingConversions = [];
  for (const id of pending) push(target, id);
  return pending.length;
}
