// Homepage info card links: phone, WhatsApp and directions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { directionsHref, eventWhatsappMessage, internationalDigits, telHref, whatsappHref, whatsappMessageHref } from "../lib/story-info.ts";

test("international phone number is kept as digits", () => {
  assert.equal(internationalDigits("+491796881793"), "491796881793");
  assert.equal(telHref("+491796881793"), "tel:+491796881793");
  assert.equal(whatsappHref("+491796881793"), "https://wa.me/491796881793");
});

test("German national and 00-prefixed numbers become international", () => {
  assert.equal(internationalDigits("0179 6881793"), "491796881793");
  assert.equal(internationalDigits("00491796881793"), "491796881793");
  assert.equal(telHref("0179 6881793"), "tel:+491796881793");
});

test("directions link encodes the address and points to Google Maps directions", () => {
  const url = new URL(directionsHref("Anton-Saefkow-Allee 2A, 14772 Brandenburg an der Havel"));
  assert.equal(url.origin + url.pathname, "https://www.google.com/maps/dir/");
  assert.equal(url.searchParams.get("api"), "1");
  assert.equal(url.searchParams.get("destination"), "Anton-Saefkow-Allee 2A, 14772 Brandenburg an der Havel");
});

test("event WhatsApp link carries an editable, encoded message", () => {
  const de = eventWhatsappMessage("Silvester mit DJ Deddy", "2026-12-31", "de");
  assert.equal(de, "Hallo Bailamos, ich möchte gern Plätze für „Silvester mit DJ Deddy“ am 31. Dezember 2026 reservieren. Anzahl Personen: ");
  assert.match(eventWhatsappMessage("New Year's Eve", "2026-12-31", "en"), /reserve places for "New Year's Eve" on 31 December 2026/);
  const url = new URL(whatsappMessageHref("0179 6881793", de));
  assert.equal(url.origin + url.pathname, "https://wa.me/491796881793");
  assert.equal(url.searchParams.get("text"), de);
});
