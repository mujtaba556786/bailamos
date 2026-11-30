// Storage limit for reservation requests (privacy page, section 5 and 6): personal details are kept
// 3 months after the reservation date, then removed. Rows stay so date, time and guest counts remain
// available as anonymous statistics. Run by hand from the admin ("Kontaktdaten jetzt löschen",
// components/admin-retention-reminder.tsx via app/api/admin/retention/route.ts).
import { berlinDate } from "./booking-policy.ts";

export const RETENTION_MONTHS = 3;
export const ANONYMISED_NAME = "Anonymisiert";

/** The first date that is still kept: reservations dated before it are anonymised. */
export function retentionCutoff(today: string, months = RETENTION_MONTHS): string {
  const [year, month, day] = today.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

// A row still holds personal data if any of these fields is filled. Hashes and fingerprints are derived
// from name, phone and email, so they go too. Rows already cleared are skipped, which keeps runs cheap.
const STILL_PERSONAL = `(customer_name <> '${ANONYMISED_NAME}' OR customer_phone <> '' OR customer_email <> ''
  OR occasion <> '' OR dietary <> '' OR notes <> '' OR cancel_token <> '' OR change_reason <> ''
  OR booking_key_hash IS NOT NULL OR booking_payload_hash IS NOT NULL OR duplicate_fingerprint IS NOT NULL)`;

export const COUNT_SQL = `SELECT COUNT(*) AS count FROM reservations WHERE date < ? AND ${STILL_PERSONAL}`;

const CLEAR_EVENT_REASONS_SQL = `UPDATE reservation_events SET reason = ''
  WHERE reason <> '' AND reservation_id IN (SELECT id FROM reservations WHERE date < ?)`;

const ANONYMISE_SQL = `UPDATE reservations SET customer_name = '${ANONYMISED_NAME}', customer_phone = '', customer_email = '',
  occasion = '', dietary = '', notes = '', cancel_token = '', change_reason = '',
  booking_key_hash = NULL, booking_payload_hash = NULL, duplicate_fingerprint = NULL, updated_at = ?
  WHERE date < ? AND ${STILL_PERSONAL}`;

export type RetentionResult = { cutoff: string; due: number; anonymised: number; dryRun: boolean };

/** Anonymises reservations older than the storage limit. With dryRun it only counts them. */
export async function anonymiseExpiredReservations(db: D1Database, { now = new Date(), dryRun = false } = {}): Promise<RetentionResult> {
  const cutoff = retentionCutoff(berlinDate(now));
  const row = await db.prepare(COUNT_SQL).bind(cutoff).first<{ count: number }>();
  const due = Number(row?.count ?? 0);
  if (dryRun || due === 0) return { cutoff, due, anonymised: 0, dryRun };
  const [, result] = await db.batch([
    db.prepare(CLEAR_EVENT_REASONS_SQL).bind(cutoff),
    db.prepare(ANONYMISE_SQL).bind(now.toISOString(), cutoff),
  ]);
  return { cutoff, due, anonymised: Number(result.meta?.changes ?? 0), dryRun };
}
