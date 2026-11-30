// Mobile bottom bar: four items, in order, with the right targets. Run: npm run test:quick-nav
import { test } from "node:test";
import assert from "node:assert/strict";
import { quickNavItems, MAPS_URL } from "../lib/quick-nav.ts";

test("German bar: Speisekarte, Kontakt, Anfahrt, Reservieren", () => {
  const items = quickNavItems("de");
  assert.deepEqual(items.map((i) => i.label), ["Speisekarte", "Kontakt", "Anfahrt", "Reservieren"]);
  assert.deepEqual(items.map((i) => i.href), ["/menu", "/#contact", MAPS_URL, "/reservieren"]);
});

test("English bar uses English labels and English routes", () => {
  const items = quickNavItems("en");
  assert.deepEqual(items.map((i) => i.label), ["Menu", "Contact", "Directions", "Book"]);
  assert.equal(items[0].href, "/en/menu");
  assert.equal(items[1].href, "/en#contact");
  assert.equal(items[3].href, "/en/reservieren");
});

test("only the directions link leaves the site", () => {
  assert.deepEqual(quickNavItems("de").filter((i) => i.external).map((i) => i.key), ["directions"]);
});
