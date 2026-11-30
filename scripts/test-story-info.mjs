// Homepage intro helpers: phone and directions links, and the opening-hours line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyHoursLabel, directionsHref, internationalDigits, telHref } from "../lib/story-info.ts";

test("international phone number is kept as digits", () => {
  assert.equal(internationalDigits("+491796881793"), "491796881793");
  assert.equal(telHref("+491796881793"), "tel:+491796881793");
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

test("same hours every day give a short daily line in both languages", () => {
  const week = Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => [day, "12:00-22:00"]));
  assert.equal(dailyHoursLabel(week, "de"), "Täglich 12–22 Uhr");
  assert.equal(dailyHoursLabel(week, "en"), "Daily 12:00–22:00");
});

test("different hours on some days return null (the caller shows the full list)", () => {
  assert.equal(dailyHoursLabel({ monday: "12:00-22:00", sunday: "11:30-21:00" }, "de"), null);
  assert.equal(dailyHoursLabel({}, "de"), null);
});
