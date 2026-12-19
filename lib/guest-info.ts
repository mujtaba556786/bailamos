// Guest-facing facts for the reservation page and the homepage FAQ.
// Everything comes from the operations config (address, phone, email, hours, group rule) or describes the
// real booking flow. Do not add prices, reviews or promises here that the data does not back up.
import type { OperationsConfig } from "./operations-config.ts";
import { groupNoteText } from "./booking-rules.ts";
import { openingHoursSentence } from "./opening-hours.ts";
import { openingHoursPrefix } from "./opening-state.ts";
import { berlinDate } from "./booking-policy.ts";
import type { Locale } from "./i18n";

type Restaurant = OperationsConfig["restaurant"];

// "+491738609300" → "+49 173 86 09 300" for reading (the same format as the footer and Impressum); links keep the raw number.
export function displayPhone(phone: string) {
  const compact = phone.replace(/\s+/g, "");
  const mobile = compact.match(/^\+49(1\d{2})(\d{7})$/);
  if (mobile) return `+49 ${mobile[1]} ${mobile[2].slice(0, 2)} ${mobile[2].slice(2, 4)} ${mobile[2].slice(4)}`;
  const match = compact.match(/^\+49(1\d{2})(\d{4,})$/);
  return match ? `+49 ${match[1]} ${match[2]}` : phone;
}

// "+49 3381 2181443" → "03381 2181443": the way a German guest dials it.
export function nationalPhone(phone: string) {
  return displayPhone(phone).replace(/^\+49\s*/, "0");
}

// Inviting line for the homepage celebrations section. The threshold follows the online booking limit:
// groups above it cannot book online, so they are asked to get in touch directly.
export function celebrationInvite(restaurant: Restaurant, locale: Locale) {
  const from = restaurant.reservation.guestSelectLimit + 1;
  return locale === "en"
    ? `Birthday, company party or a big table with friends – we are happy to plan it with you. From ${from} people, it is best to contact us directly.`
    : `Geburtstag, Firmenfeier oder großer Tisch mit Freunden – wir planen gern mit Ihnen. Ab ${from} Personen sprechen Sie uns am besten direkt an.`;
}

export function groupRule(restaurant: Restaurant, locale: Locale) {
  const { largeGroupNote, guestSelectLimit } = restaurant.reservation;
  return groupNoteText(locale === "en" ? largeGroupNote.en : largeGroupNote.de, guestSelectLimit, displayPhone(restaurant.contact.phone));
}

export function bookingSteps(locale: Locale) {
  return locale === "en"
    ? [
        "Choose the date, time and number of guests.",
        "Enter your name, phone number and email address.",
        "You first receive a request confirmation. Your reservation is confirmed once the restaurant accepts the request. With your personal link you can manage or cancel the request later.",
      ]
    : [
        "Datum, Uhrzeit und Anzahl der Gäste wählen.",
        "Name, Telefonnummer und E-Mail-Adresse angeben.",
        "Sie erhalten zunächst eine Anfragebestätigung. Verbindlich ist der Tisch, sobald das Restaurant die Anfrage bestätigt. Mit Ihrem persönlichen Link können Sie die Anfrage später verwalten oder stornieren.",
      ];
}

// Homepage FAQ. One array: add a question by adding an entry. `parts` is the visible answer (text and tappable links),
// `answer` the same text as plain words for the FAQPage structured data, `actions` optional buttons under the answer.
export type FaqLink = { href: string; label: string };
export type FaqPart = string | FaqLink;
export type FaqAction = FaqLink & { kind: "primary" | "secondary" };
export type FaqItem = { question: string; parts: FaqPart[]; answer: string; actions: FaqAction[] };

const faqItem = (question: string, parts: FaqPart[], actions: FaqAction[] = []): FaqItem => ({
  question, parts, actions, answer: parts.map((part) => (typeof part === "string" ? part : part.label)).join(""),
});

export function homeFaq(restaurant: Restaurant, locale: Locale, today: string = berlinDate()): FaqItem[] {
  const phoneLabel = displayPhone(restaurant.contact.phone), email = restaurant.contact.email;
  const phone: FaqLink = { href: `tel:${restaurant.contact.phone.replace(/\s+/g, "")}`, label: phoneLabel };
  const mail: FaqLink = { href: `mailto:${email}`, label: email };
  const groupSize = restaurant.reservation.guestSelectLimit, hours = openingHoursPrefix(today, locale) + openingHoursSentence(restaurant.openingHours, locale);
  return locale === "en"
    ? [
        faqItem("How do I book a table?", ["Book online in under a minute: pick date, time and party size, then add your contact details. We'll confirm your request."], [
          { kind: "primary", href: "/en/reservieren", label: "Reserve a table" },
          { kind: "secondary", href: phone.href, label: `Call ${phoneLabel}` },
        ]),
        faqItem("Can I book for a larger group?", [`Yes — for groups of more than ${groupSize}, contact us directly so we can prepare the right table: `, mail, " or ", phone, "."]),
        faqItem("What are your opening hours?", [hours]),
        faqItem("Is there parking?", ["Yes, there is free parking for our guests right next to the restaurant."]),
        faqItem("Is the restaurant wheelchair accessible?", ["Yes, Bailamos Waldcafé is wheelchair accessible."]),
        faqItem("Can I celebrate a birthday or company party with you?", [`Yes. Groups of up to ${groupSize} people can book online; larger groups can reach us by email at `, mail, " or by phone on ", phone, "."]),
        faqItem("Do you have vegetarian dishes?", ["Yes, for example vegetarian quesadillas, enchiladas, burritos and tacos."]),
      ]
    : [
        faqItem("Wie kann ich einen Tisch reservieren?", ["Online in weniger als einer Minute: Datum, Uhrzeit und Personenzahl wählen, dann Ihre Kontaktdaten angeben. Wir bestätigen Ihre Anfrage."], [
          { kind: "primary", href: "/reservieren", label: "Tisch reservieren" },
          { kind: "secondary", href: phone.href, label: `Anrufen: ${phoneLabel}` },
        ]),
        faqItem("Kann ich für eine größere Gruppe reservieren?", [`Ja – für Gruppen über ${groupSize} Personen kontaktieren Sie uns bitte direkt, damit wir den passenden Tisch vorbereiten können: `, mail, " oder ", phone, "."]),
        faqItem("Wann haben Sie geöffnet?", [hours]),
        faqItem("Gibt es Parkplätze?", ["Ja, direkt am Haus gibt es kostenlose Parkplätze für unsere Gäste."]),
        faqItem("Ist das Restaurant rollstuhlgerecht?", ["Ja, das Bailamos Waldcafé ist rollstuhlgerecht."]),
        faqItem("Kann ich bei euch Geburtstag oder eine Firmenfeier feiern?", [`Ja. Gruppen bis ${groupSize} Personen reservieren online, größere Gruppen per E-Mail an `, mail, " oder unter ", { ...phone, label: nationalPhone(restaurant.contact.phone) }, "."]),
        faqItem("Gibt es vegetarische Gerichte?", ["Ja, zum Beispiel Quesadillas, Enchiladas, Burritos und Tacos vegetarisch."]),
      ];
}

export function faqJsonLd(items: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })),
  };
}
