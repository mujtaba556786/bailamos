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

// Google Maps directions to the restaurant address (opens the route, not just a pin).
export function directionsHref(address: string) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}
