// Links and hours text for the homepage intro. Pure functions so they can be tested without rendering.
import type { Locale } from "./i18n";

// Digits of a phone number in international form (without "+"). German national numbers (0…) become 49…
export function internationalDigits(phone: string) {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = `49${digits.slice(1)}`;
  return digits;
}

export function telHref(phone: string) {
  return `tel:+${internationalDigits(phone)}`;
}

// Google Maps directions to the restaurant address (opens the route, not just a pin).
export function directionsHref(address: string) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}

// "12:00-22:00" -> "12–22 Uhr" (de) or "12:00–22:00" (en). Whole hours lose their ":00".
function shortRange(range: string, locale: Locale) {
  const [from, to] = range.split("-").map((time) => time.trim());
  if (!from || !to) return range;
  if (locale === "en") return `${from}–${to}`;
  const hour = (time: string) => (time.endsWith(":00") ? time.slice(0, -3) : time);
  return `${hour(from)}–${hour(to)} Uhr`;
}

// One line for the intro when every day has the same hours ("Täglich 12–22 Uhr"). Returns null otherwise.
export function dailyHoursLabel(openingHours: Record<string, string>, locale: Locale) {
  const values = Object.values(openingHours);
  if (!values.length || !values.every((value) => value === values[0])) return null;
  return `${locale === "en" ? "Daily" : "Täglich"} ${shortRange(values[0], locale)}`;
}
