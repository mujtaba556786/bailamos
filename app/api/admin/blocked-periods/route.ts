import { env } from "cloudflare:workers";
import { requireTab } from "../../../../lib/admin-auth.ts";
import { bookingResponse, readBody, requireJson } from "../../../../lib/booking-http.ts";
import { BookingError, berlinDate, localParts } from "../../../../lib/booking-policy.ts";
import { getOperations, saveOperations, type OperationsConfig } from "../../../../lib/operations-config.ts";
import { addPeriod, removePeriod, upcomingPeriods, BlockedPeriodError, type BlockedPeriod } from "../../../../lib/blocked-periods.ts";
// Temporary online reservation blocks (date + time range) for the reservations tab.
// Staff with the reservations tab may use this. It only changes booking.blockedPeriods; reservations are never touched.

function berlinNow(now = new Date()) {
  const p = localParts(now);
  return { today: berlinDate(now), time: `${p.hour}:${p.minute}` };
}
function db() {
  if (!env.DB) throw new Error("Missing DB");
  return env.DB;
}
function view(periods: BlockedPeriod[]) {
  const { today, time } = berlinNow();
  return { periods: upcomingPeriods(periods, today, time), today, now: time };
}
// Read, change, save with the stored version. Retries if the settings were saved in between, so nothing is overwritten.
async function update(change: (periods: BlockedPeriod[]) => BlockedPeriod[]) {
  const database = db();
  for (let attempt = 0; attempt < 3; attempt++) {
    const { config, version } = await getOperations(database);
    let next: BlockedPeriod[];
    try { next = change(config.booking.blockedPeriods); }
    catch (error) { if (error instanceof BlockedPeriodError) throw new BookingError(422, "INVALID_PERIOD", error.message); throw error; }
    const updated: OperationsConfig = { ...config, booking: { ...config.booking, blockedPeriods: next } };
    try { return (await saveOperations(database, updated, version)).config.booking.blockedPeriods; }
    catch (error) { if (!(error instanceof BookingError && error.code === "STALE_CONFIG") || attempt === 2) throw error; }
  }
  throw new BookingError(409, "STALE_CONFIG", "Bitte erneut versuchen.");
}

export async function GET(request: Request) {
  return bookingResponse(async () => {
    await requireTab(request, "reservations");
    const { config } = await getOperations(db());
    return view(config.booking.blockedPeriods);
  });
}
// Body: { date: "2026-12-11", start: "17:00", end: "19:00" }
export async function POST(request: Request) {
  return bookingResponse(async () => {
    await requireTab(request, "reservations");
    requireJson(request);
    const body = await readBody(request, 1000);
    const { today, time } = berlinNow();
    let added: { period: BlockedPeriod; merged: boolean } | null = null;
    const periods = await update((list) => { const result = addPeriod(list, body, today, time); added = { period: result.added, merged: result.merged }; return result.periods; });
    return { ...view(periods), added };
  });
}
// Body: { id: "2026-12-11_1700-1900" }
export async function DELETE(request: Request) {
  return bookingResponse(async () => {
    await requireTab(request, "reservations");
    requireJson(request);
    const body = await readBody(request, 1000);
    if (!body || typeof body.id !== "string" || body.id.length > 40) throw new BookingError(400, "INVALID_PERIOD", "Ungültige Angaben.");
    return view(await update((periods) => removePeriod(periods, body.id)));
  });
}
