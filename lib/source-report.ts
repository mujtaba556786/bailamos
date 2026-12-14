// "Reservierungen nach Herkunft": real numbers straight from the reservations table, nothing estimated.
// Period = when the reservation was MADE (created_at), counted in Berlin days.
import { BookingError } from './booking-policy.ts';
import { cleanToken } from './attribution.ts';

const REAL = "('confirmed','arrived','seated','completed')";
const LOST = "('cancelled','declined','no_show')";
const MAX_DAYS = 366;
// Business Profile bookings saved before 15 Dec 2026 were stored as google_ads (utm_source=google). Reported as
// google_business here, with the same rule as lib/attribution.ts isGoogleBusinessLink.
const SOURCE = "CASE WHEN source = 'google_ads' AND (utm_campaign = 'gbp' OR utm_medium IN ('organic','gbp','local')) THEN 'google_business' ELSE COALESCE(source, 'unknown') END";

export type SourceRow = { source: string; reservations: number; guests: number; confirmed: number; confirmedGuests: number; pending: number; cancelled: number };
export type SourceReport = { from: string; to: string; campaign: string | null; rows: SourceRow[]; totals: Omit<SourceRow, 'source'>; campaigns: { campaign: string; reservations: number }[] };

function validDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}

// The UTC instant of 00:00 in Berlin on that day (handles summer/winter time).
export function berlinMidnightUtc(day: string) {
  const guess = Date.parse(`${day}T00:00:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(guess)).map(part => [part.type, part.value]));
  const berlinAsUtc = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  return new Date(guess - (berlinAsUtc - guess)).toISOString();
}

export function parseReportQuery(params: URLSearchParams) {
  const from = params.get('from') || '', to = params.get('to') || '';
  if (!validDay(from) || !validDay(to) || from > to) throw new BookingError(400, 'INVALID_RANGE', 'Bitte einen gültigen Zeitraum wählen.');
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_DAYS) throw new BookingError(400, 'RANGE_TOO_LONG', 'Der Zeitraum darf höchstens ein Jahr umfassen.');
  const rawCampaign = params.get('campaign') || '';
  const campaign = rawCampaign ? cleanToken(rawCampaign) : null;
  if (rawCampaign && !campaign) throw new BookingError(400, 'INVALID_CAMPAIGN', 'Ungültige Kampagne.');
  return { from, to, campaign };
}

function nextDay(day: string) {
  const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10);
}

export async function sourceReport(db: D1Database, query: { from: string; to: string; campaign: string | null }): Promise<SourceReport> {
  const start = berlinMidnightUtc(query.from), end = berlinMidnightUtc(nextDay(query.to));
  const filter = query.campaign ? ' AND utm_campaign = ?' : '';
  const binds = query.campaign ? [start, end, query.campaign] : [start, end];
  const result = await db.prepare(`SELECT ${SOURCE} AS source, COUNT(*) AS reservations, COALESCE(SUM(guest_count), 0) AS guests,
      SUM(CASE WHEN status IN ${REAL} THEN 1 ELSE 0 END) AS confirmed,
      SUM(CASE WHEN status IN ${REAL} THEN guest_count ELSE 0 END) AS confirmedGuests,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status IN ${LOST} THEN 1 ELSE 0 END) AS cancelled
    FROM reservations WHERE created_at >= ? AND created_at < ?${filter}
    GROUP BY 1 ORDER BY reservations DESC, source`).bind(...binds).all<SourceRow>();
  const campaigns = await db.prepare(`SELECT utm_campaign AS campaign, COUNT(*) AS reservations FROM reservations
    WHERE utm_campaign IS NOT NULL GROUP BY utm_campaign ORDER BY reservations DESC LIMIT 50`).all<{ campaign: string; reservations: number }>();
  const rows = result.results.map(row => ({ source: row.source, reservations: Number(row.reservations), guests: Number(row.guests), confirmed: Number(row.confirmed), confirmedGuests: Number(row.confirmedGuests), pending: Number(row.pending), cancelled: Number(row.cancelled) }));
  const totals = rows.reduce((sum, row) => ({ reservations: sum.reservations + row.reservations, guests: sum.guests + row.guests, confirmed: sum.confirmed + row.confirmed, confirmedGuests: sum.confirmedGuests + row.confirmedGuests, pending: sum.pending + row.pending, cancelled: sum.cancelled + row.cancelled }),
    { reservations: 0, guests: 0, confirmed: 0, confirmedGuests: 0, pending: 0, cancelled: 0 });
  return { from: query.from, to: query.to, campaign: query.campaign, rows, totals, campaigns: campaigns.results.map(c => ({ campaign: c.campaign, reservations: Number(c.reservations) })) };
}
