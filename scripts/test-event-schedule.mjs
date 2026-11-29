// Public event list: past and unpublished events never reach guests. Run: npm run test:events
import { test } from "node:test";
import assert from "node:assert/strict";
import { upcomingPublishedEvents } from "../lib/event-schedule.ts";
import { getDefaultsEvents } from "./helpers/default-events.mjs";
import { readFileSync } from "node:fs";

const ev = (id, date, published = true) => ({ id, date, published });

test("an event dated before today is hidden, even when published", () => {
  const list = upcomingPublishedEvents([ev("expired", "2026-11-25")], "2026-11-30");
  assert.deepEqual(list, []);
});

test("an event dated today stays visible", () => {
  assert.deepEqual(upcomingPublishedEvents([ev("today", "2026-11-30")], "2026-11-30").map((e) => e.id), ["today"]);
});

test("unpublished and undated events are hidden", () => {
  const list = upcomingPublishedEvents([ev("draft", "2027-01-01", false), ev("undated", "")], "2026-11-30");
  assert.deepEqual(list, []);
});

test("upcoming events are sorted by date, earliest first", () => {
  const list = upcomingPublishedEvents([ev("silvester", "2026-12-31"), ev("xmas", "2026-12-01"), ev("old", "2026-11-25")], "2026-11-30");
  assert.deepEqual(list.map((e) => e.id), ["xmas", "silvester"]);
});

test("the input array is not reordered", () => {
  const input = [ev("b", "2026-12-31"), ev("a", "2026-12-01")];
  upcomingPublishedEvents(input, "2026-11-30");
  assert.deepEqual(input.map((e) => e.id), ["b", "a"]);
});

test("the default content no longer contains the expired opening event", () => {
  const ids = getDefaultsEvents().map((e) => e.id);
  assert.ok(!ids.includes("bailamos-opening"));
  assert.ok(ids.includes("silvester-2026"));
});

test("booking mode: contact stays contact, anything else becomes online", async () => {
  const { validateMarketingContent } = await import("../lib/marketing-content.ts");
  const base = { id: "a", title: { de: "A" }, summary: { de: "B" }, date: "2026-12-31", time: "20:00", image: "/x.webp", published: true };
  const defaults = JSON.parse(readFileSync(new URL("../data/marketing.json", import.meta.url), "utf8"));
  const content = validateMarketingContent({ ...defaults, events: [
    { ...base, id: "contact-event", bookingMode: "contact" },
    { ...base, id: "online-event", bookingMode: "online" },
    { ...base, id: "missing-mode" },
    { ...base, id: "junk-mode", bookingMode: "tickets" },
  ] });
  assert.deepEqual(content.events.filter((e) => e.id !== "bailamos-opening").map((e) => [e.id, e.bookingMode]), [
    ["contact-event", "contact"], ["online-event", "online"], ["missing-mode", "online"], ["junk-mode", "online"],
  ]);
});

test("the default Silvester event is phone or email only", () => {
  const silvester = getDefaultsEvents().find((e) => e.id === "silvester-2026");
  assert.equal(silvester.bookingMode, "contact");
});
