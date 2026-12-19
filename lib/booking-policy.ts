import restaurant from "../data/restaurant.json" with { type: "json" };
import tables from "../data/tables.json" with { type: "json" };
import type { OperationsConfig } from "./operations-config.ts";
import { isTimeBlocked, BLOCKED_PERIOD_MESSAGE } from "./blocked-periods.ts";

export const TIME_ZONE = "Europe/Berlin";
export const DURATION = restaurant.reservation.durationMinutes;
export const INTERVAL = restaurant.reservation.intervalMinutes;
export const BOOKING_HORIZON_DAYS = 180;
export const LEAD_MINUTES = 30;
export const bookableTables = tables.filter((table) => table.enabled);
export const ONLINE_MAX_GUESTS = Math.min(restaurant.reservation.maximumGuests, restaurant.reservation.guestSelectLimit);
const policy=(config?:OperationsConfig)=>({restaurant:config?.restaurant??restaurant,tables:config?.tables??tables,leadMinutes:config?.booking.leadMinutes??LEAD_MINUTES,horizonDays:config?.booking.horizonDays??BOOKING_HORIZON_DAYS});
export const bookableTablesFor=(config?:OperationsConfig)=>policy(config).tables.filter(table=>table.enabled);
export const onlineMaxGuests=(config?:OperationsConfig)=>Math.min(policy(config).restaurant.reservation.maximumGuests,policy(config).restaurant.reservation.guestSelectLimit);
// Online, a table takes any party up to the online maximum: the restaurant adds chairs or combines tables on the day.
export const seatsFit=(table:{capacity:number},guests:number,config?:OperationsConfig)=>table.capacity>=guests||guests<=onlineMaxGuests(config);

export class BookingError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
export function localParts(now: Date) {
  return Object.fromEntries(clock.formatToParts(now).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
}
export function berlinDate(now = new Date()) {
  const p = localParts(now);
  return `${p.year}-${p.month}-${p.day}`;
}
export function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}
export function minuteOfDay(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}
export function validateDate(date: unknown, now = new Date(),config?:OperationsConfig): asserts date is string {
  if (!validDate(date)) throw new BookingError(400, "INVALID_DATE", "Bitte wählen Sie ein gültiges Datum.");
  if (date < berlinDate(now)) throw new BookingError(400, "PAST_DATE", "Bitte wählen Sie einen zukünftigen Termin.");
  const horizon=policy(config).horizonDays;
  if (date > addDays(berlinDate(now), horizon)) throw new BookingError(400, "BOOKING_HORIZON", `Reservierungen sind bis ${horizon} Tage im Voraus möglich.`);
  if (policy(config).restaurant.reservation.blockedDates?.includes(date)) throw new BookingError(422, "BLOCKED_DATE", "An diesem Tag sind Online-Reservierungen nicht möglich. Bitte wählen Sie einen anderen Tag oder rufen Sie uns an.");
}
export function validateGuests(value: unknown,config?:OperationsConfig): asserts value is number {
  const maximum=policy(config).restaurant.reservation.maximumGuests,maxOnline=onlineMaxGuests(config);
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > maximum) {
    throw new BookingError(400, "INVALID_GUESTS", "Bitte prüfen Sie die Gästezahl.");
  }
  if (value > maxOnline) throw new BookingError(422, "GROUP_REQUEST_REQUIRED", `Online können wir aktuell bis zu ${maxOnline} Personen reservieren. Für größere Gruppen stimmen Sie die Plätze bitte direkt mit dem Restaurant ab.`);
}
import { OPENING_DATE } from "./opening-state.ts";
import { FIRST_ONLINE_BOOKING_MINUTE, LAST_ONLINE_BOOKING_MINUTE } from "./online-booking-start.ts";
const FIRST_BOOKABLE_MINUTE_ON_OPENING_DAY = 17 * 60; // TODO: make this an admin setting
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
// Opening hours of a day in minutes, e.g. [720, 1320]; a closing time after midnight is above 1440.
export function openingWindow(date: string,config?:OperationsConfig): [number, number] | null {
  const day = weekdays[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const hours = policy(config).restaurant.openingHours[day];
  if (hours === "closed") return null;
  const [open, close] = hours.split("-").map(minuteOfDay);
  return [open, close <= open ? close + 1440 : close];
}
export function serviceWindow(date: string,config?:OperationsConfig): [number, number] | null {
  const opening = openingWindow(date,config);
  if (!opening) return null;
  const [open, close] = opening;
  // Opening day: bookings start at 17:00 (the opening event starts then too). Other days: online bookings start at 12:30 at the earliest.
  const floor = date === OPENING_DATE ? FIRST_BOOKABLE_MINUTE_ON_OPENING_DAY : FIRST_ONLINE_BOOKING_MINUTE;
  // Only raise the start when the floor falls inside the day's hours (late-opening days keep their own start).
  const first = open < floor && floor < close ? floor : open;
  return [first, close];
}

// Latest start: the table time fits before closing, or 21:00 on days open until at least 22:00.
function lastStart(close: number, duration: number) {
  return close >= LAST_ONLINE_BOOKING_MINUTE + 60 ? Math.max(close - duration, LAST_ONLINE_BOOKING_MINUTE) : close - duration;
}

// Find all UTC instants matching the local wall time. Reject DST gaps/folds instead
// of silently shifting a guest's selection or selecting an arbitrary offset.
export function wallTimeToEpoch(date: string, time: string) {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const offsets = new Set<number>();
  for (const delta of [-12, 0, 12]) {
    const instant = wall + delta * 3600000;
    const p = localParts(new Date(instant));
    offsets.add(Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - instant);
  }
  const candidates = [...offsets].map((offset) => wall - offset).filter((instant) => {
    const p = localParts(new Date(instant));
    return `${p.year}-${p.month}-${p.day}` === date && `${p.hour}:${p.minute}` === time;
  });
  if (candidates.length !== 1) throw new BookingError(400, "AMBIGUOUS_TIME", "Diese Uhrzeit ist wegen der Zeitumstellung nicht eindeutig. Bitte wählen Sie eine andere Uhrzeit.");
  return candidates[0] / 1000;
}

export function slot(date: unknown, time: unknown, now = new Date(),config?:OperationsConfig) {
  validateDate(date, now,config);
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new BookingError(400, "INVALID_TIME", "Bitte wählen Sie eine gültige Uhrzeit.");
  // Temporary online block (admin "Temporäre Reservierungssperre"). Only new online bookings pass through slot().
  if (isTimeBlocked(config?.booking.blockedPeriods, date, time)) throw new BookingError(422, "BLOCKED_PERIOD", BLOCKED_PERIOD_MESSAGE);
  const p=policy(config),duration=p.restaurant.reservation.durationMinutes,interval=p.restaurant.reservation.intervalMinutes;
  const window = serviceWindow(date,config);
  if (!window) throw new BookingError(422, "CLOSED", "An diesem Tag haben wir geschlossen. Bitte wählen Sie einen anderen Tag.");
  const start = minuteOfDay(time);
  if (start < window[0] || start > lastStart(window[1], duration) || (start - window[0]) % interval !== 0) {
    throw new BookingError(422, "OUTSIDE_SERVICE", "Dieser Termin liegt außerhalb unserer reservierbaren Zeiten.");
  }
  const startsAt = wallTimeToEpoch(date, time);
  if (startsAt < now.getTime() / 1000 + p.leadMinutes * 60) throw new BookingError(422, "TOO_SOON", `Bitte wählen Sie einen Termin mit mindestens ${p.leadMinutes} Minuten Vorlauf.`);
  return { date, time, startsAt, endsAt: startsAt + duration * 60 };
}

export function serviceTimes(date: string, now = new Date(),config?:OperationsConfig) {
  const p=policy(config),duration=p.restaurant.reservation.durationMinutes,interval=p.restaurant.reservation.intervalMinutes;
  const window = serviceWindow(date,config);
  if (!window) return [];
  const result: string[] = [];
  for (let minute = window[0]; minute <= lastStart(window[1], duration) && minute < 1440; minute += interval) {
    const time = `${Math.floor(minute / 60).toString().padStart(2, "0")}:${(minute % 60).toString().padStart(2, "0")}`;
    try { slot(date, time, now,config); result.push(time); } catch (error) { if (!(error instanceof BookingError)) throw error; }
  }
  return result;
}

function field(value: unknown, label: string, max: number, optional = false) {
  if (optional && (value === undefined || value === null)) return "";
  if (typeof value !== "string") throw new BookingError(400, "INVALID_DETAILS", `Bitte prüfen Sie ${label}.`);
  const normalized = value.trim().normalize("NFC");
  if ((!optional && normalized.length === 0) || normalized.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(normalized)) {
    throw new BookingError(400, "INVALID_DETAILS", `Bitte prüfen Sie ${label} (maximal ${max} Zeichen).`);
  }
  return normalized;
}
export function parseBooking(body: unknown,config?:OperationsConfig) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new BookingError(400, "INVALID_REQUEST", "Ungültige Reservierungsdaten.");
  const b = body as Record<string, unknown>;
  if (!validDate(b.date) || typeof b.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) throw new BookingError(400, "INVALID_SLOT", "Bitte prüfen Sie Datum und Uhrzeit.");
  validateGuests(b.guestCount,config);
  const guestCount = b.guestCount;
  const customer = b.customer as Record<string, unknown> | undefined;
  const name = field(customer?.name, "den Namen", 120);
  const email = field(customer?.email, "die E-Mail-Adresse", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BookingError(400, "INVALID_EMAIL", "Bitte geben Sie eine gültige E-Mail-Adresse ein.");
  const phone = field(customer?.phone, "die Telefonnummer", 40).replace(/[\s().-]/g, "");
  if (!/^\+?\d{7,15}$/.test(phone)) throw new BookingError(400, "INVALID_PHONE", "Bitte geben Sie eine gültige Telefonnummer ein.");
  const tableId = b.tableId === undefined ? "restaurant-choice" : field(b.tableId, "den Tisch", 60);
  if (tableId !== "restaurant-choice" && !bookableTablesFor(config).some((table) => table.id === tableId && seatsFit(table, guestCount, config))) throw new BookingError(422, "INVALID_TABLE", "Dieser Tisch passt nicht zur Gästezahl oder ist nicht buchbar.");
  if (b.marketingConsent !== undefined && typeof b.marketingConsent !== "boolean") throw new BookingError(400, "INVALID_CONSENT", "Bitte prüfen Sie die Newsletter-Auswahl.");
  if (b.feedbackConsent !== undefined && typeof b.feedbackConsent !== "boolean") throw new BookingError(400, "INVALID_CONSENT", "Bitte prüfen Sie die Auswahl zur Feedback-E-Mail.");
  return { date: b.date, time: b.time, guestCount: b.guestCount, tableId, customer: { name, email, phone }, occasion: field(b.occasion, "den Anlass", 120, true), dietary: field(b.dietary, "die Ernährungsangabe", 120, true), notes: field(b.notes, "die Wünsche", 2000, true), marketingConsent: b.marketingConsent === true, feedbackConsent: b.feedbackConsent === true, locale: b.locale === "en" ? "en" : "de" };
}
export type BookingInput = ReturnType<typeof parseBooking>;
