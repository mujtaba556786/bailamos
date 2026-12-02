// Conversion signal for Google Tag Manager (GTM-5CRNVB7V), which forwards it to Google Ads and Meta.
// Only the reservation id is sent: a random "R-<uuid>" with no name, email, phone, date or guest count.
// Nothing here loads a tracking script; GTM itself loads only after cookie consent (components/analytics.tsx).
const RESERVATION_ID = /^R-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type TrackingWindow = { dataLayer?: unknown[]; __bailamosTrackedReservations?: string[] };

// The reservation id from a reservation API answer, only when the request really succeeded.
export function successfulReservationId(ok: boolean, result: unknown): string | null {
  if (!ok || !result || typeof result !== 'object') return null;
  const r = result as { ok?: unknown; error?: unknown; reservation?: { id?: unknown } };
  if (r.ok !== true || r.error) return null;
  const id = r.reservation?.id;
  return typeof id === 'string' && RESERVATION_ID.test(id) ? id : null;
}

// Pushes `reservation_success` once per reservation. A retried request returns the same reservation
// (idempotency key), so the id is remembered for this page and a second push is skipped.
export function trackReservationSuccess(id: string | null, target: TrackingWindow | undefined = typeof window === 'undefined' ? undefined : window as unknown as TrackingWindow) {
  if (!target || !id || !RESERVATION_ID.test(id)) return false;
  const tracked = (target.__bailamosTrackedReservations ||= []);
  if (tracked.includes(id)) return false;
  tracked.push(id);
  target.dataLayer = target.dataLayer || [];
  target.dataLayer.push({ event: 'reservation_success', reservation_id: String(id) });
  return true;
}
