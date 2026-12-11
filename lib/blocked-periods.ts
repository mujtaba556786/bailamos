// Temporary blocks for ONLINE reservations: a date plus a start and end time (Berlin wall clock).
// A block stops new online bookings whose arrival time is from `start` up to (not including) `end`.
// Example 17:00–19:00 on a 30-min grid: 17:00, 17:30, 18:00, 18:30 are blocked; 16:30 and 19:00 stay bookable.
// Existing reservations are never touched. No React, no DB here, so it can be tested on its own.
export type BlockedPeriod = { id: string; date: string; start: string; end: string };

export const BLOCKED_PERIOD_MESSAGE = "Für diesen Zeitraum sind aktuell keine Online-Reservierungen möglich. Bitte wählen Sie eine andere Uhrzeit.";
export const MAX_BLOCKED_PERIODS = 300;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class BlockedPeriodError extends Error {}

function validDay(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export const periodId = (date: string, start: string, end: string) => `${date}_${start.replace(":", "")}-${end.replace(":", "")}`;

// Throws BlockedPeriodError with a German message staff can read.
export function parsePeriod(value: unknown): BlockedPeriod {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  if (!validDay(v.date)) throw new BlockedPeriodError("Bitte ein gültiges Datum wählen.");
  if (typeof v.start !== "string" || !TIME.test(v.start)) throw new BlockedPeriodError("Bitte eine gültige Startzeit wählen (z. B. 17:00).");
  if (typeof v.end !== "string" || !TIME.test(v.end)) throw new BlockedPeriodError("Bitte eine gültige Endzeit wählen (z. B. 19:00).");
  if (minutes(v.end) <= minutes(v.start)) throw new BlockedPeriodError("Die Endzeit muss nach der Startzeit liegen.");
  return { id: periodId(v.date, v.start, v.end), date: v.date, start: v.start, end: v.end };
}

// Joins overlapping or touching blocks of the same day into one (17:00–19:00 + 18:00–21:30 → 17:00–21:30),
// so staff always see one entry per closed time range.
export function mergeSameDay(periods: readonly BlockedPeriod[]): BlockedPeriod[] {
  const result: BlockedPeriod[] = [];
  for (const p of sortPeriods([...periods])) {
    const last = result[result.length - 1];
    if (last && last.date === p.date && p.start <= last.end) {
      const end = p.end > last.end ? p.end : last.end;
      result[result.length - 1] = { id: periodId(last.date, last.start, end), date: last.date, start: last.start, end };
    } else result.push({ ...p });
  }
  return result;
}

// For stored settings: keeps valid entries, drops invalid ones, merges same-day overlaps, sorted.
// Lenient on purpose: settings that fail validation fall back to defaults, and one bad entry must not cause that.
export function normalisePeriods(value: unknown): BlockedPeriod[] {
  if (!Array.isArray(value)) return [];
  const seen = new Map<string, BlockedPeriod>();
  for (const entry of value) {
    try { const period = parsePeriod(entry); seen.set(period.id, period); } catch (error) { if (!(error instanceof BlockedPeriodError)) throw error; }
  }
  return mergeSameDay([...seen.values()]).slice(0, MAX_BLOCKED_PERIODS);
}

export function sortPeriods(periods: BlockedPeriod[]) {
  return [...periods].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

// Is an online booking at this arrival time blocked? Overlapping blocks simply add up (any match blocks).
export function isTimeBlocked(periods: readonly BlockedPeriod[] | undefined, date: string, time: string) {
  if (!periods?.length || !TIME.test(time)) return false;
  const at = minutes(time);
  return periods.some((p) => p.date === date && minutes(p.start) <= at && at < minutes(p.end));
}

// Blocks that still matter: future days, or today with an end time still ahead (Berlin time).
export function upcomingPeriods(periods: readonly BlockedPeriod[], today: string, nowTime: string) {
  return sortPeriods(periods.filter((p) => p.date > today || (p.date === today && p.end > nowTime)));
}

// Adds a block; past days are cleaned out on the way. A block that overlaps or touches one on the same day is merged
// with it (`merged: true`, `added` is the joined range). Refuses blocks already covered and blocks already over.
export function addPeriod(periods: readonly BlockedPeriod[], input: unknown, today: string, nowTime: string) {
  const period = parsePeriod(input);
  if (period.date < today || (period.date === today && period.end <= nowTime)) throw new BlockedPeriodError("Dieser Zeitraum liegt bereits in der Vergangenheit.");
  const kept = periods.filter((p) => p.date >= today);
  const covering = kept.find((p) => p.date === period.date && p.start <= period.start && period.end <= p.end);
  if (covering) throw new BlockedPeriodError(`Dieser Zeitraum ist bereits gesperrt (${covering.start}–${covering.end} Uhr).`);
  if (kept.length >= MAX_BLOCKED_PERIODS) throw new BlockedPeriodError("Zu viele gesperrte Zeiträume. Bitte zuerst alte entfernen.");
  const next = mergeSameDay([...kept, period]);
  const added = next.find((p) => p.date === period.date && p.start <= period.start && period.end <= p.end)!;
  return { periods: next, added, merged: added.id !== period.id };
}

export function removePeriod(periods: readonly BlockedPeriod[], id: string) {
  if (!periods.some((p) => p.id === id)) throw new BlockedPeriodError("Dieser Zeitraum ist nicht (mehr) gesperrt.");
  return periods.filter((p) => p.id !== id);
}

// Used by the admin UI to mark a block that is running right now.
export function isActiveNow(period: BlockedPeriod, today: string, nowTime: string) {
  return period.date === today && period.start <= nowTime && nowTime < period.end;
}

// The blocks of one day as guests see them: overlapping or touching blocks merged, e.g. 17:00–19:00 + 18:00–20:30 → 17:00–20:30.
export function mergedRanges(periods: readonly BlockedPeriod[] | undefined, date: string) {
  const ranges: { start: string; end: string }[] = [];
  for (const p of sortPeriods((periods ?? []).filter((x) => x.date === date))) {
    const last = ranges[ranges.length - 1];
    if (last && p.start <= last.end) { if (p.end > last.end) last.end = p.end; }
    else ranges.push({ start: p.start, end: p.end });
  }
  return ranges;
}
