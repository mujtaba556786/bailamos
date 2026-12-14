// Links for the homepage info card. Pure functions so they can be tested without rendering.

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

export function whatsappHref(phone: string) {
  return `https://wa.me/${internationalDigits(phone)}`;
}

// WhatsApp chat with a pre-written message the guest can still edit before sending (nothing is sent automatically).
export function whatsappMessageHref(phone: string, message: string) {
  return `${whatsappHref(phone)}?text=${encodeURIComponent(message)}`;
}

// The pre-written message for reserving places at an event, e.g. Silvester.
export function eventWhatsappMessage(title: string, date: string, locale: "de" | "en") {
  const day = new Date(`${date}T12:00:00Z`).toLocaleDateString(locale === "en" ? "en-GB" : "de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" });
  return locale === "en"
    ? `Hello Bailamos, I would like to reserve places for "${title}" on ${day}. Number of people: `
    : `Hallo Bailamos, ich möchte gern Plätze für „${title}“ am ${day} reservieren. Anzahl Personen: `;
}

// Google Maps directions to the restaurant address (opens the route, not just a pin).
export function directionsHref(address: string) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}
