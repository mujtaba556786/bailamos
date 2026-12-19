// Admin "Datum/Uhrzeit ändern": moves an open or confirmed booking to another date, time, guest count or table.
// Staff may use every slot inside the opening hours (the online form starts later and has extra limits).
// A table that is already taken only gives a warning, because the restaurant decides on the day.
import { BookingError, addDays, berlinDate, openingWindow, serviceWindow, validDate, wallTimeToEpoch } from './booking-policy.ts';
import { digest } from './booking-service.ts';
import { isTimeBlocked } from './blocked-periods.ts';
import type { OperationsConfig } from './operations-config.ts';

export const RESCHEDULE_MAX_GUESTS = 24;
export const RESCHEDULE_STATUSES = ['pending', 'confirmed'];
export const isNoTable = (id: unknown) => String(id).startsWith('open-') || id === 'restaurant-choice';

export type RescheduleInput = { date: string; time: string; guests: number; tableId: string | null };
export type TableConflict = { id: string; code: string; name: string; time: string; guests: number };
type Row = { id: string; short_code: string | null; status: string; version: number; date: string; time: string; guest_count: number; duration_minutes: number; table_id: string; customer_name: string; customer_email: string; customer_phone: string; duplicate_fingerprint: string | null };

const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const germanDate = (date: string) => date.split('-').reverse().join('.');

// Start times on a day: inside the opening hours, in the same steps as the online form, without times already past.
export function staffTimes(date: string, config: OperationsConfig, now = new Date()) {
  const opening = openingWindow(date, config), online = serviceWindow(date, config);
  if (!opening || !online) return [];
  const step = config.restaurant.reservation.intervalMinutes, times: string[] = [];
  for (let minute = online[0] - Math.floor((online[0] - opening[0]) / step) * step; minute < opening[1] && minute < 1440; minute += step) {
    try { if (wallTimeToEpoch(date, clock(minute)) > now.getTime() / 1000) times.push(clock(minute)); } catch { /* skipped by the clock change */ }
  }
  return times;
}

// Tables staff can choose: all that are switched on, plus the booking's own table.
export function staffTables(config: OperationsConfig, currentTableId = '') {
  return config.tables.filter(table => table.enabled || table.id === currentTableId).map(({ id, name, capacity }) => ({ id, name, capacity }));
}

function checkDate(value: unknown, now: Date): string {
  if (!validDate(value)) throw new BookingError(400, 'INVALID_DATE', 'Bitte ein gültiges Datum wählen.');
  if (value < berlinDate(now)) throw new BookingError(400, 'PAST_DATE', 'Das Datum liegt in der Vergangenheit.');
  if (value > addDays(berlinDate(now), 366)) throw new BookingError(400, 'INVALID_DATE', 'Das Datum liegt mehr als ein Jahr in der Zukunft.');
  return value;
}

export function parseReschedule(body: unknown, config: OperationsConfig, currentTableId = '', now = new Date()): RescheduleInput {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const date = checkDate(b.date, now);
  if (typeof b.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) throw new BookingError(400, 'INVALID_TIME', 'Bitte eine gültige Uhrzeit wählen.');
  if (!openingWindow(date, config)) throw new BookingError(422, 'CLOSED', 'An diesem Tag ist das Restaurant geschlossen.');
  if (wallTimeToEpoch(date, b.time) <= now.getTime() / 1000) throw new BookingError(400, 'PAST_TIME', 'Diese Uhrzeit ist bereits vorbei.');
  if (!staffTimes(date, config, now).includes(b.time)) throw new BookingError(422, 'OUTSIDE_SERVICE', 'Diese Uhrzeit liegt außerhalb der Öffnungszeiten oder passt nicht zum Zeitraster.');
  if (typeof b.guests !== 'number' || !Number.isInteger(b.guests) || b.guests < 1 || b.guests > RESCHEDULE_MAX_GUESTS) throw new BookingError(400, 'INVALID_GUESTS', `Bitte 1 bis ${RESCHEDULE_MAX_GUESTS} Gäste angeben.`);
  const tableId = b.tableId;
  if (tableId !== null && (typeof tableId !== 'string' || !staffTables(config, currentTableId).some(table => table.id === tableId))) throw new BookingError(400, 'INVALID_TABLE', 'Bitte einen gültigen Tisch oder „Ohne Tisch“ wählen.');
  return { date, time: b.time, guests: b.guests, tableId };
}

// Active bookings on the same table whose table time overlaps.
export async function tableConflicts(db: D1Database, ownId: string, tableId: string | null, date: string, time: string, durationMinutes: number): Promise<TableConflict[]> {
  if (!tableId) return [];
  const startsAt = wallTimeToEpoch(date, time), endsAt = startsAt + durationMinutes * 60;
  const rows = await db.prepare(`SELECT id,short_code,customer_name,time,guest_count FROM reservations WHERE table_id = ? AND id <> ? AND status IN ('pending','confirmed','arrived','seated') AND (
      (starts_at IS NOT NULL AND starts_at < ? AND ends_at > ?)
      OR (starts_at IS NULL AND julianday(date || ' ' || time) < julianday(? || ' ' || ?) + ? / 1440.0 AND julianday(? || ' ' || ?) < julianday(date || ' ' || time) + duration_minutes / 1440.0)
    ) ORDER BY date,time LIMIT 20`).bind(tableId, ownId, endsAt, startsAt, date, time, durationMinutes, date, time).all<{ id: string; short_code: string | null; customer_name: string; time: string; guest_count: number }>();
  return rows.results.map(row => ({ id: row.id, code: row.short_code || row.id, name: row.customer_name, time: row.time, guests: row.guest_count }));
}

// Days and times that are closed for online booking stay possible for staff, but the form points them out.
export function onlineBlockNotice(config: OperationsConfig, date: string, time: string) {
  return config.restaurant.reservation.blockedDates?.includes(date) || isTimeBlocked(config.booking.blockedPeriods, date, time)
    ? 'Für diesen Termin sind Online-Reservierungen gesperrt. Bitte prüfen, ob er wirklich möglich ist.' : '';
}

const tableLabel = (id: string, config: OperationsConfig) => isNoTable(id) ? 'Ohne Tisch' : config.tables.find(table => table.id === id)?.name || id;

// History text, e.g. "Umgebucht: 20.12.2026 16:00 → 13:00, Tisch 12 → Ohne Tisch".
export function rescheduleSummary(before: { date: string; time: string; guests: number; table: string }, after: { date: string; time: string; guests: number; table: string }) {
  const moved = before.date !== after.date || before.time !== after.time, parts: string[] = [];
  if (moved) parts.push(`${germanDate(before.date)} ${before.time} → ${before.date === after.date ? '' : `${germanDate(after.date)} `}${after.time}`);
  if (before.guests !== after.guests) parts.push(`Gäste ${before.guests} → ${after.guests}`);
  if (before.table !== after.table) parts.push(`${before.table} → ${after.table}`);
  return `${moved ? 'Umgebucht' : 'Geändert'}: ${parts.join(', ')}`;
}

export async function loadReschedulable(db: D1Database, id: unknown) {
  if (typeof id !== 'string' || !id || id.length > 100) throw new BookingError(400, 'INVALID_ID', 'Ungültige Reservierung.');
  const row = await db.prepare('SELECT id,short_code,status,version,date,time,guest_count,duration_minutes,table_id,customer_name,customer_email,customer_phone,duplicate_fingerprint FROM reservations WHERE id = ?').bind(id).first<Row>();
  if (!row) throw new BookingError(404, 'NOT_FOUND', 'Reservierung nicht gefunden.');
  if (!RESCHEDULE_STATUSES.includes(row.status)) throw new BookingError(409, 'NOT_RESCHEDULABLE', 'Nur offene oder bestätigte Reservierungen können geändert werden.');
  return row;
}

export async function rescheduleBooking(db: D1Database, body: unknown, config: OperationsConfig, now = new Date()) {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (!Number.isInteger(b.version) || Number(b.version) < 0) throw new BookingError(400, 'INVALID_REQUEST', 'Bitte die aktuelle Version angeben.');
  const row = await loadReschedulable(db, b.id), version = Number(b.version);
  const stale = () => new BookingError(409, 'STALE_VERSION', 'Die Reservierung wurde inzwischen geändert. Bitte aktualisieren.');
  if (row.version !== version) throw stale();
  const next = parseReschedule(b, config, row.table_id, now);
  // Without a table every booking has its own pseudo-table, like online bookings without a table.
  const tableId = next.tableId ?? (isNoTable(row.table_id) ? row.table_id : `open-${row.id}`);
  if (row.date === next.date && row.time === next.time && row.guest_count === next.guests && row.table_id === tableId) throw new BookingError(400, 'NO_CHANGES', 'Es wurde nichts geändert.');
  const summary = rescheduleSummary(
    { date: row.date, time: row.time, guests: row.guest_count, table: tableLabel(row.table_id, config) },
    { date: next.date, time: next.time, guests: next.guests, table: tableLabel(tableId, config) });
  const conflicts = await tableConflicts(db, row.id, next.tableId, next.date, next.time, row.duration_minutes);
  const startsAt = wallTimeToEpoch(next.date, next.time), stamp = now.toISOString();
  // The duplicate check follows the new date, so the guest can book the old time again.
  const fingerprint = row.duplicate_fingerprint && await digest(JSON.stringify([row.customer_email, row.customer_phone, next.date, next.time, next.guests]));
  let result;
  try {
    // Both or neither: the change and its history entry.
    [result] = await db.batch([
      db.prepare(`UPDATE reservations SET date = ?,time = ?,guest_count = ?,table_id = ?,starts_at = ?,ends_at = ?,duplicate_fingerprint = ?,version = version + 1,updated_by = 'owner',updated_at = ? WHERE id = ? AND version = ? AND status IN ('pending','confirmed')`)
        .bind(next.date, next.time, next.guests, tableId, startsAt, startsAt + row.duration_minutes * 60, fingerprint, stamp, row.id, version),
      db.prepare(`INSERT INTO reservation_events (id,reservation_id,previous_status,status,actor,reason,version,created_at) SELECT ?,id,status,status,'owner',?,version,? FROM reservations WHERE id = ? AND version = ? AND updated_at = ? ON CONFLICT(id) DO NOTHING`)
        .bind(`${row.id}:${version + 1}`, summary, stamp, row.id, version + 1, stamp),
    ]);
  } catch (error) {
    if (String(error).includes('duplicate_fingerprint')) throw new BookingError(409, 'DUPLICATE_BOOKING', 'Dieser Gast hat zu diesem Termin bereits eine Reservierung mit gleicher Personenzahl.');
    throw error;
  }
  if (!result.meta.changes) throw stale();
  return { ok: true as const, id: row.id, status: row.status, version: version + 1, date: next.date, time: next.time, guests: next.guests, summary, conflicts,
    before: { date: row.date, time: row.time, guests: row.guest_count },
    // For the guest mail: the new table name ('' = no fixed table), only when the table changed.
    ...(row.table_id === tableId ? {} : { table: next.tableId ? tableLabel(next.tableId, config) : '' }) };
}
