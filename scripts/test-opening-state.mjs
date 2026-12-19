// Opening date rules and the one price format. Run: npm run test:opening-state
import { test } from "node:test";
import assert from "node:assert/strict";
import { OPENING_DATE, isBeforeOpening, firstBookableDay, openingDayLabel, openingHoursPrefix } from "../lib/opening-state.ts";
import { formatPrice } from "../lib/price.ts";

test("the opening date is 27 November 2026", () => {
  assert.equal(OPENING_DATE, "2026-11-27");
});

test("before opening, the booking form starts on the opening day", () => {
  assert.equal(isBeforeOpening("2026-11-16"), true);
  assert.equal(firstBookableDay("2026-11-16"), "2026-11-27");
});

test("from the opening day on, the first bookable day is today", () => {
  assert.equal(isBeforeOpening("2026-11-27"), false);
  assert.equal(firstBookableDay("2026-11-27"), "2026-11-27");
  assert.equal(firstBookableDay("2026-12-03"), "2026-12-03");
});

test("labels and hours prefixes", () => {
  assert.equal(openingDayLabel("en"), "27 November");
  assert.equal(openingDayLabel("de"), "27. November");
  assert.equal(openingHoursPrefix("2026-11-16", "en"), "From 27 November: ");
  assert.equal(openingHoursPrefix("2026-11-16", "de"), "Ab 27. November: ");
  assert.equal(openingHoursPrefix("2026-12-03", "en"), "");
});

test("one price format: EN €5.90, DE 5,90 €", () => {
  assert.equal(formatPrice(5.9, "en"), "€5.90");
  assert.equal(formatPrice(5.9, "de"), "5,90 €");
  assert.equal(formatPrice(19.5, "de"), "19,50 €");
  assert.equal(formatPrice(19.5, "en"), "€19.50");
});

test("placeholder wording in events is caught before saving", async () => {
  const { placeholderErrors, getMarketingContent } = await import("../lib/marketing-content.ts");
  const { content: base } = await getMarketingContent();
  const bad = structuredClone(base);
  bad.events = [{ ...(base.events[0] ?? {}), id: "x", title: { de: "Test", en: "Test" }, teaser: { de: "", en: "" }, summary: { de: "Termin, Uhrzeit und Programm werden nach Bestätigung ergänzt.", en: "ok" } }];
  assert.equal(placeholderErrors(bad).length, 1);
  const good = structuredClone(bad);
  good.events[0].summary.de = "Mexikanische Küche, Cocktails und Musik.";
  assert.equal(placeholderErrors(good).length, 0);
});

test("opening day bookings start at 17:00, other days start online at 12:30", async () => {
  const { serviceWindow, serviceTimes } = await import("../lib/booking-policy.ts");
  const openingDay = serviceWindow("2026-11-27");
  assert.equal(openingDay[0], 17 * 60);
  const lateDay = serviceWindow("2026-12-01");
  assert.equal(lateDay[0], 12 * 60 + 30);
  const times = serviceTimes("2026-11-27", new Date("2026-11-16T10:00:00Z"));
  assert.equal(times[0], "17:00");
  assert.ok(!times.includes("16:30"));
});

test("online bookings start at 12:30 although the restaurant opens at 12:00", async () => {
  const { serviceTimes, slot, BookingError } = await import("../lib/booking-policy.ts");
  const { defaultOperations } = await import("../lib/operations-config.ts");
  const now = new Date("2026-12-11T06:00:00Z"); // 07:00 in Berlin, the day before
  const times = serviceTimes("2026-12-12", now, defaultOperations);
  assert.equal(times[0], "12:30");
  assert.ok(!times.includes("12:00"));
  assert.ok(times.includes("13:00") && times.includes("20:00"));
  assert.equal(times.at(-1), "21:00"); // owner rule: guests can book up to 21:00
  // The server refuses 12:00 too, so the API cannot be used to book it directly.
  assert.throws(() => slot("2026-12-12", "12:00", now, defaultOperations), (e) => e instanceof BookingError && e.code === "OUTSIDE_SERVICE");
  assert.equal(slot("2026-12-12", "12:30", now, defaultOperations).time, "12:30");
});

test("the last online booking is 21:00 when open until 22:00; shorter and longer days keep the table-time rule", async () => {
  const { serviceTimes, slot } = await import("../lib/booking-policy.ts");
  const { defaultOperations } = await import("../lib/operations-config.ts");
  const now = new Date("2026-12-11T06:00:00Z"), DAY = "2026-12-12"; // a Saturday
  const withHours = (hours) => { const config = structuredClone(defaultOperations); config.restaurant.openingHours.saturday = hours; return config; };
  const last = (hours) => serviceTimes(DAY, now, withHours(hours)).at(-1);
  assert.equal(last("12:00-22:00"), "21:00");
  assert.equal(last("12:00-23:00"), "21:00");
  assert.equal(last("12:00-00:00"), "22:00");
  assert.equal(last("12:00-21:00"), "19:00");
  assert.equal(last("12:00-15:00"), "13:00");
  const booked = slot(DAY, "21:00", now, withHours("12:00-22:00"));
  assert.equal(booked.endsAt - booked.startsAt, 120 * 60, "the table time stays 2 hours");
  for (const time of ["21:30", "22:00"]) assert.throws(() => slot(DAY, time, now, withHours("12:00-22:00")), { code: "OUTSIDE_SERVICE" });
});

test("days opening at or after 12:30 keep their own first slot", async () => {
  const { serviceWindow, serviceTimes } = await import("../lib/booking-policy.ts");
  const { defaultOperations } = await import("../lib/operations-config.ts");
  const config = structuredClone(defaultOperations);
  config.restaurant.openingHours.saturday = "18:00-23:00";
  config.restaurant.openingHours.sunday = "11:00-22:00";
  config.restaurant.openingHours.monday = "22:00-01:00";
  assert.equal(serviceWindow("2026-12-12", config)[0], 18 * 60);
  assert.equal(serviceTimes("2026-12-13", new Date("2026-12-11T06:00:00Z"), config)[0], "12:30");
  assert.deepEqual(serviceWindow("2026-12-14", config), [22 * 60, 25 * 60]);
});
