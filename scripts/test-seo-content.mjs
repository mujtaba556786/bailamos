// Page titles, opening-hours text and FAQ facts. Run: node --test scripts/test-seo-content.mjs
import { test } from "node:test";
import { register } from "node:module";
import assert from "node:assert/strict";
import { brandTitle, TITLE_MAX } from "../lib/page-title.ts";
import { groupedOpeningHours, openingHoursSentence } from "../lib/opening-hours.ts";
import { bookingSteps, displayPhone, groupRule, homeFaq, faqJsonLd, celebrationInvite } from "../lib/guest-info.ts";
import { defaultSeo, defaultSeoSchedule } from "../lib/seo-content.ts";
import { defaultOperations } from "../lib/operations-config.ts";
import restaurantData from "../data/restaurant.json" with { type: "json" };

test("titles end with the brand exactly once", () => {
  assert.equal(brandTitle("Speisekarte | Mexikanische Küche | Bailamos"), "Speisekarte | Mexikanische Küche | Bailamos");
  assert.equal(brandTitle("Speisekarte | Bailamos | Bailamos"), "Speisekarte | Bailamos");
  assert.equal(brandTitle("Impressum"), "Impressum | Bailamos");
  assert.equal(brandTitle("Tisch reservieren | Bailamos Brandenburg an der Havel"), "Tisch reservieren | Bailamos Brandenburg an der Havel");
  assert.equal(brandTitle("  Menu  "), "Menu | Bailamos");
  assert.equal(brandTitle(""), "Bailamos");
});

test("default SEO titles stay within 60 characters and the home text has no opening date", () => {
  for (const page of Object.values(defaultSeo.pages)) for (const lang of ["de", "en"]) assert.ok(brandTitle(page.title[lang]).length <= TITLE_MAX, page.title[lang]);
  assert.doesNotMatch(defaultSeo.pages.home.description.de + defaultSeo.pages.home.description.en, /Eröffnung|Opening|2026/);
  assert.match(defaultSeo.pages.home.description.de, /Anton-Saefkow-Allee 2A, 14772 Brandenburg an der Havel/);
});

test("opening hours are grouped from the data file", () => {
  // The data file holds the saved hours: open every day 12:00–22:00.
  assert.deepEqual(groupedOpeningHours(restaurantData.openingHours, "de"), [{ days: "Mo–So", hours: "12:00–22:00 Uhr" }]);
  assert.equal(openingHoursSentence(restaurantData.openingHours, "en"), "Every day, 12:00–22:00.");
  const daily = Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((d) => [d, "12:00-22:00"]));
  assert.equal(openingHoursSentence(daily, "de"), "Täglich 12:00–22:00 Uhr.");
  assert.equal(openingHoursSentence(daily, "en"), "Every day, 12:00–22:00.");
  assert.equal(openingHoursSentence({ ...daily, monday: "closed", tuesday: "closed", wednesday: "closed", thursday: "closed", friday: "closed", saturday: "closed", sunday: "closed" }, "de"), "Mo–So geschlossen.");
});

test("FAQ and group rule use only the configured facts", () => {
  const r = defaultOperations.restaurant;
  assert.equal(displayPhone("+491738609300"), "+49 173 86 09 300");
  // The phone in every answer comes from the settings value (data/restaurant.json by default), so a new number changes the FAQ too.
  assert.equal(displayPhone(r.contact.phone), "+49 3381 2181443");
  const moved = { ...r, contact: { ...r.contact, phone: "+491701234567" } };
  assert.match(homeFaq(moved, "en", "2026-12-03")[1].answer, /\+49 170 12 34 567\.$/);
  assert.ok(!JSON.stringify(homeFaq(moved, "de", "2026-12-03")).includes("3381 2181443"));
  assert.equal(groupRule(r, "de"), "Für Gruppen über 6 Personen schreiben Sie uns bitte per E-Mail an info@bailamos-waldcafe.de oder rufen Sie uns an unter +49 3381 2181443.");
  // After the opening day, so the hours carry no "From 27 November:" prefix.
  const faq = homeFaq(r, "en", "2026-12-03"), de = homeFaq(r, "de", "2026-12-03");
  assert.equal(faq.length, 7);
  assert.equal(de.length, 7);
  assert.equal(faq[0].answer, "Book online in under a minute: pick date, time and party size, then add your contact details. We'll confirm your request.");
  assert.deepEqual(faq[0].actions, [
    { kind: "primary", href: "/en/reservieren", label: "Reserve a table" },
    { kind: "secondary", href: "tel:+4933812181443", label: "Call +49 3381 2181443" },
  ]);
  assert.equal(de[0].actions[0].href, "/reservieren");
  assert.equal(de[0].actions[1].label, "Anrufen: +49 3381 2181443");
  // Group answer: plain text for the structured data, tappable email and phone in the visible answer.
  assert.equal(faq[1].answer, "Yes — for groups of more than 6, contact us directly so we can prepare the right table: info@bailamos-waldcafe.de or +49 3381 2181443.");
  assert.deepEqual(faq[1].parts.filter((part) => typeof part !== "string"), [{ href: "mailto:info@bailamos-waldcafe.de", label: "info@bailamos-waldcafe.de" }, { href: "tel:+4933812181443", label: "+49 3381 2181443" }]);
  assert.match(de[1].answer, /^Ja – für Gruppen über 6 Personen kontaktieren Sie uns bitte direkt/);
  assert.equal(faq[2].answer, openingHoursSentence(r.openingHours, "en"));
  // Before the opening day the hours get the prefix.
  assert.equal(homeFaq(r, "en", "2026-11-16")[2].answer, "From 27 November: " + openingHoursSentence(r.openingHours, "en"));
  // The opening-hours question as guests read it before the opening day.
  assert.equal(homeFaq(r, "de", "2026-11-16")[2].answer, "Ab 27. November: Täglich 12:00–22:00 Uhr.");
  assert.equal(homeFaq(r, "en", "2026-11-16")[2].answer, "From 27 November: Every day, 12:00–22:00.");
  assert.equal(de[2].answer, openingHoursSentence(r.openingHours, "de"));
  for (const item of [...faq, ...de]) assert.doesNotMatch(item.answer, /€|EUR|Bewertung|review|\d\.\d Sterne|stars/i);
  assert.equal(bookingSteps("de").length, 3);
  assert.match(bookingSteps("en")[2], /restaurant accepts/);
  const ld = faqJsonLd(faq);
  assert.equal(ld["@type"], "FAQPage");
  assert.equal(ld.mainEntity[1].acceptedAnswer.text, faq[1].answer);
});

test("celebrations line invites guests and follows the online booking limit", () => {
  const restaurant = (limit) => ({ reservation: { guestSelectLimit: limit } });
  assert.equal(celebrationInvite(restaurant(24), "de"), "Geburtstag, Firmenfeier oder großer Tisch mit Freunden – wir planen gern mit Ihnen. Ab 25 Personen sprechen Sie uns am besten direkt an.");
  assert.match(celebrationInvite(restaurant(10), "en"), /^Birthday, company party .* From 11 people, it is best to contact us directly\.$/);
});

test("the four guest questions have the exact owner texts, visible and in the structured data", () => {
  const r = structuredClone(defaultOperations.restaurant);
  r.reservation.guestSelectLimit = 24; // the live setting
  const expected = {
    de: [
      ["Gibt es Parkplätze?", "Ja, direkt am Haus gibt es kostenlose Parkplätze für unsere Gäste."],
      ["Ist das Restaurant rollstuhlgerecht?", "Ja, das Bailamos Waldcafé ist rollstuhlgerecht."],
      ["Kann ich bei euch Geburtstag oder eine Firmenfeier feiern?", "Ja. Gruppen bis 24 Personen reservieren online, größere Gruppen per E-Mail an info@bailamos-waldcafe.de oder unter 03381 2181443."],
      ["Gibt es vegetarische Gerichte?", "Ja, zum Beispiel Quesadillas, Enchiladas, Burritos und Tacos vegetarisch."],
    ],
    en: [
      ["Is there parking?", "Yes, there is free parking for our guests right next to the restaurant."],
      ["Is the restaurant wheelchair accessible?", "Yes, Bailamos Waldcafé is wheelchair accessible."],
      ["Can I celebrate a birthday or company party with you?", "Yes. Groups of up to 24 people can book online; larger groups can reach us by email at info@bailamos-waldcafe.de or by phone on +49 3381 2181443."],
      ["Do you have vegetarian dishes?", "Yes, for example vegetarian quesadillas, enchiladas, burritos and tacos."],
    ],
  };
  for (const lang of ["de", "en"]) {
    const items = homeFaq(r, lang, "2026-12-19");
    const visible = items.map((item) => [item.question, item.parts.map((part) => (typeof part === "string" ? part : part.label)).join("")]);
    const structured = faqJsonLd(items).mainEntity.map((entry) => [entry.name, entry.acceptedAnswer.text]);
    assert.deepEqual(visible.slice(3), expected[lang]);
    assert.deepEqual(structured, visible, "visible text and JSON-LD must match word for word");
  }
  // The German number is only written differently; the link still dials the international number.
  assert.deepEqual(homeFaq(r, "de", "2026-12-19")[5].parts.filter((part) => typeof part !== "string").map((part) => part.href), ["mailto:info@bailamos-waldcafe.de", "tel:+4933812181443"]);
});

test("planned January texts fit the title and description limits", () => {
  for (const lang of ["de", "en"]) {
    assert.ok(brandTitle(defaultSeoSchedule.eventsTitle[lang]).length <= TITLE_MAX, lang);
    assert.equal(brandTitle(defaultSeoSchedule.eventsTitle[lang]), defaultSeoSchedule.eventsTitle[lang]);
    // 170 is the longest description the admin can save.
    for (const field of ["homeDescription", "eventsDescription"]) assert.ok(defaultSeoSchedule[field][lang].length <= 170, `${field} ${lang}: ${defaultSeoSchedule[field][lang].length}`);
  }
});

test("the Restaurant JSON-LD says price range €€", async () => {
  register("./test-hooks/loader.mjs", import.meta.url); // lib/seo.ts uses extensionless imports
  const { restaurantJsonLd } = await import("../lib/seo.ts");
  const ld = restaurantJsonLd(defaultOperations.restaurant, []);
  assert.equal(ld["@type"], "Restaurant");
  assert.equal(ld.priceRange, "€€");
});
