// Admin "Datum/Uhrzeit ändern" for one booking. Both methods need a login session with the reservations tab.
import { env } from 'cloudflare:workers';
import { requireTab } from '../../../../../lib/admin-auth.ts';
import { adminRateLimit } from '../../../../../lib/admin-rate-limit.ts';
import { bookingResponse, readBody, requireJson } from '../../../../../lib/booking-http.ts';
import { BookingError, validDate } from '../../../../../lib/booking-policy.ts';
import { getOperations } from '../../../../../lib/operations-config.ts';
import { loadReschedulable, onlineBlockNotice, rescheduleBooking, staffTables, staffTimes, tableConflicts } from '../../../../../lib/reschedule.ts';
import { sendReservationMailResult, type MailResult } from '../../../../../lib/reservation-mail.ts';

async function database(request: Request) {
  await requireTab(request, 'reservations');
  if (!env.DB) throw new Error('Missing DB');
  return env.DB;
}

// ?id=…&date=…[&time=…&table=…]: start times of the day, tables, and bookings already on the chosen table.
export async function GET(request: Request) {
  return bookingResponse(async () => {
    const db = await database(request), params = new URL(request.url).searchParams;
    const row = await loadReschedulable(db, params.get('id')), { config } = await getOperations(db);
    const date = params.get('date'), time = params.get('time') || '', table = params.get('table') || '';
    if (!validDate(date)) throw new BookingError(400, 'INVALID_DATE', 'Bitte ein gültiges Datum wählen.');
    const times = staffTimes(date, config), tables = staffTables(config, row.table_id), known = times.includes(time);
    return {
      times, tables,
      conflicts: known && tables.some(item => item.id === table) ? await tableConflicts(db, row.id, table, date, time, row.duration_minutes) : [],
      notice: known ? onlineBlockNotice(config, date, time) : '',
    };
  });
}

// { id, version, date, time, guests, tableId: string | null, notifyGuest?: boolean }
export async function POST(request: Request) {
  return bookingResponse(async () => {
    const db = await database(request);
    requireJson(request);
    const body = await readBody(request, 2000);
    const notify = body?.notifyGuest;
    if (notify !== undefined && typeof notify !== 'boolean') throw new BookingError(400, 'INVALID_REQUEST', 'Ungültige Anfrage.');
    if (notify) await adminRateLimit(db, request, 'resend');
    const { config } = await getOperations(db);
    const result = await rescheduleBooking(db, body, config);
    if (!notify) return result;
    const mail = await mailGuest(db, result, config.restaurant.contact.email);
    return { ...result, mail };
  });
}

async function mailGuest(db: D1Database, change: Awaited<ReturnType<typeof rescheduleBooking>>, restaurantEmail?: string): Promise<MailResult> {
  const row = await db.prepare('SELECT short_code,customer_name,customer_email FROM reservations WHERE id = ?').bind(change.id).first<{ short_code: string | null; customer_name: string; customer_email: string }>();
  const mail: MailResult = row?.customer_email
    ? await sendReservationMailResult(env, change.status === 'pending' ? 'rescheduled-request' : 'rescheduled', {
        id: change.id, reference: row.short_code || undefined, name: row.customer_name, email: row.customer_email,
        date: change.date, time: change.time, guests: change.guests, before: change.before, table: change.table, restaurantEmail: restaurantEmail || undefined,
      })
    : { sent: false, reason: 'keine E-Mail-Adresse gespeichert' };
  // Not "E-Mail …": that prefix offers "Erneut senden", which would send the confirmation instead.
  const reason = mail.sent ? 'Änderungs-E-Mail gesendet' : `Änderungs-E-Mail fehlgeschlagen${mail.reason ? `: ${mail.reason}` : ''}`.slice(0, 200);
  await db.prepare(`INSERT INTO reservation_events (id,reservation_id,previous_status,status,actor,reason,version,created_at) VALUES (?,?,?,?,'system',?,?,?) ON CONFLICT(id) DO NOTHING`)
    .bind(`${change.id}:mail:${change.version}`, change.id, change.status, change.status, reason, change.version, new Date().toISOString()).run();
  return mail;
}
