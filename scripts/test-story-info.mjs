// Homepage info card links: phone, WhatsApp and directions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { directionsHref, internationalDigits, telHref, whatsappHref } from "../lib/story-info.ts";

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
