import { digest } from './booking-service.ts';
import { BookingError, addDays, berlinDate, validDate } from './booking-policy.ts';

// Who may be asked for a review, and who already was. Used by the daily feedback email (lib/feedback-mail.ts)
// and by campaigns to "Gäste mit Besuch" (lib/newsletter-send.ts).
const SITE_URL = 'https://bailamos-waldcafe.de';
const TOKEN_PATTERN = /^[a-f0-9]{48}$/;
const MAX_RANGE_DAYS = 366;
// Not cancelled, declined, no-show or still open. "seated" lies between arrived and completed.
export const VISIT_STATUSES = ['confirmed', 'arrived', 'seated', 'completed'];
export const VISIT_STATUS_SQL = VISIT_STATUSES.map(status => `'${status}'`).join(',');

export type VisitRange = { from: string; to: string };

export function parseVisitRange(from: unknown, to: unknown, now = new Date()): VisitRange {
  if (!validDate(from) || !validDate(to)) throw new BookingError(400, 'INVALID_RANGE', 'Bitte einen gültigen Zeitraum wählen.');
  if (from > to) throw new BookingError(400, 'INVALID_RANGE', 'Das Von-Datum muss vor dem Bis-Datum liegen.');
  if (to >= berlinDate(now)) throw new BookingError(400, 'INVALID_RANGE', 'Der Zeitraum muss vergangen sein (bis spätestens gestern).');
  if (addDays(from, MAX_RANGE_DAYS) < to) throw new BookingError(400, 'INVALID_RANGE', 'Der Zeitraum darf höchstens ein Jahr lang sein.');
  return { from, to };
}

const emailHash = (email: string) => digest(`review:${email.trim().toLowerCase()}`);

// Which of these addresses were already asked. In chunks: D1 allows 100 bound values per query.
async function alreadyAsked(db: D1Database, hashes: string[]) {
  const found = new Set<string>();
  for (let i = 0; i < hashes.length; i += 90) {
    const part = hashes.slice(i, i + 90);
    const rows = await db.prepare(`SELECT email_hash FROM review_requests WHERE email_hash IN (${part.map(() => '?').join(',')})`).bind(...part).all<{ email_hash: string }>();
    for (const row of rows.results) found.add(row.email_hash);
  }
  return found;
}

// Guests with a visit in the range who ticked the feedback box; never anyone who unsubscribed. A newsletter
// subscription is not enough: it covers events and offers, not a request for feedback.
async function visitors(db: D1Database, range: VisitRange, email?: string) {
  const rows = await db.prepare(`SELECT DISTINCT r.customer_email AS email
    FROM reservations r LEFT JOIN newsletter_subscribers n ON n.email = r.customer_email
    WHERE r.date >= ? AND r.date <= ? AND r.status IN (${VISIT_STATUS_SQL}) AND r.customer_email <> ''
      AND COALESCE(n.status, '') <> 'unsubscribed' AND r.feedback_consent_at IS NOT NULL
      ${email === undefined ? '' : 'AND r.customer_email = ?'}
    ORDER BY r.customer_email`).bind(range.from, range.to, ...(email === undefined ? [] : [email])).all<{ email: string }>();
  return rows.results.map(row => row.email);
}

// The addresses a "Gäste mit Besuch" campaign would reach right now.
export async function visitedRecipients(db: D1Database, range: VisitRange) {
  const found = await visitors(db, range);
  const hashes = await Promise.all(found.map(emailHash));
  const asked = await alreadyAsked(db, hashes);
  return found.filter((_, index) => !asked.has(hashes[index]));
}

// Checked again just before each mail: false = consent withdrawn, unsubscribed, cancelled or otherwise no longer allowed.
export async function visitorStillAllowed(db: D1Database, range: VisitRange, email: string) {
  return (await visitors(db, range, email)).length > 0;
}

// Reserves the one review request a person ever gets, before the mail goes out. Only one caller can win.
// Returns the token for the unsubscribe link, or null when the person was already asked or has unsubscribed.
export async function claimReviewRequest(db: D1Database, email: string, source: string, now = new Date()) {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, '0')).join('');
  const result = await db.prepare('INSERT INTO review_requests (email_hash, source, token_hash, requested_at) VALUES (?, ?, ?, ?) ON CONFLICT(email_hash) DO NOTHING')
    .bind(await emailHash(email), source, await digest(token), now.toISOString()).run();
  return result.meta.changes > 0 ? token : null;
}

// The mail was definitely refused: the person may be asked another time.
export async function releaseReviewRequest(db: D1Database, email: string, source: string) {
  await db.prepare('DELETE FROM review_requests WHERE email_hash = ? AND source = ? AND unsubscribed_at IS NULL').bind(await emailHash(email), source).run();
}

// After a timeout the mail may have gone out anyway, so the reservation is kept: better no mail than two.
export function mayHaveBeenSent(error: unknown) {
  return /timeout/i.test(error instanceof Error ? error.message : '');
}

export function feedbackUnsubscribeUrl(token: string) {
  return `${SITE_URL}/api/feedback/unsubscribe?token=${token}`;
}

export async function unsubscribeFeedback(db: D1Database, token: string, now = new Date()) {
  if (!TOKEN_PATTERN.test(token)) return false;
  const result = await db.prepare('UPDATE review_requests SET unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE token_hash = ?').bind(now.toISOString(), await digest(token)).run();
  return result.meta.changes > 0;
}

// The guest told us they do not want the feedback email. Counts for all bookings with the same address, and each
// one keeps a note with the date of the former consent in its history. Returns the number of bookings changed.
export async function withdrawFeedbackConsent(db: D1Database, id: string, now = new Date()) {
  const booking = await db.prepare('SELECT customer_email FROM reservations WHERE id = ?').bind(id).first<{ customer_email: string }>();
  if (!booking) throw new BookingError(404, 'NOT_FOUND', 'Reservierung nicht gefunden.');
  const same = "feedback_consent_at IS NOT NULL AND (id = ? OR (customer_email <> '' AND customer_email = ?))";
  const [, result] = await db.batch([
    db.prepare(`INSERT INTO reservation_events (id, reservation_id, previous_status, status, actor, reason, version, created_at)
      SELECT id || ':feedback:' || ?, id, status, status, 'owner', 'Feedback-E-Mail abbestellt (Zustimmung vom ' || strftime('%d.%m.%Y', feedback_consent_at) || ')', version, ?
      FROM reservations WHERE ${same}`).bind(crypto.randomUUID(), now.toISOString(), id, booking.customer_email),
    db.prepare(`UPDATE reservations SET feedback_consent_at = NULL WHERE ${same}`).bind(id, booking.customer_email),
  ]);
  return result.meta.changes;
}

// Storage limit (admin "Kontaktdaten jetzt löschen"): recipient addresses of old "Gäste mit Besuch" campaigns.
export async function clearOldVisitRecipients(db: D1Database, cutoff: string) {
  await db.prepare(`DELETE FROM newsletter_sends WHERE campaign_id IN
    (SELECT id FROM newsletter_campaigns WHERE audience = 'visited' AND active IS NULL AND visit_to < ?)`).bind(cutoff).run();
}
