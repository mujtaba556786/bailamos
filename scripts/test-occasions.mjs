// Booking occasions: the list, the Christmas season, what the form sends, labels in the admin.
// Run: npm run test:occasions
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OCCASIONS, OTHER_MAX, findOccasion, inChristmasSeason, occasionDisplay, occasionForSubmit, occasionOptions } from "../lib/occasions.ts";
import { occasionLabel } from "../lib/admin-reservation-ui.ts";

const ids = (date) => occasionOptions(date).map((o) => o.id);

test("six occasions with German and English names and an icon", () => {
  assert.deepEqual(OCCASIONS.map((o) => o.id), ["birthday", "anniversary", "christmas", "business", "proposal", "other"]);
  for (const o of OCCASIONS) assert.ok(o.de && o.en && o.icon, o.id);
  assert.equal(new Set(OCCASIONS.map((o) => o.id)).size, OCCASIONS.length);
});

test("Weihnachtsfeier is offered only for dates from 15 November to 6 January", () => {
  for (const d of ["2026-11-15", "2026-12-03", "2026-12-24", "2026-12-31", "2027-01-01", "2027-01-06"]) assert.ok(inChristmasSeason(d), d);
  for (const d of ["2026-11-14", "2027-01-07", "2027-06-15", "2027-10-31", "", "not-a-date", "2026-1-5"]) assert.equal(inChristmasSeason(d), false, d);
  assert.ok(ids("2026-12-10").includes("christmas"));
  assert.ok(!ids("2027-03-10").includes("christmas"));
  assert.equal(ids("2027-03-10").length, 5);
});

test("what the form sends: an allowed id, the guest's own words for 'Sonstiges', nothing out of season", () => {
  assert.equal(occasionForSubmit("birthday", "", "2027-03-10"), "birthday");
  assert.equal(occasionForSubmit("christmas", "", "2026-12-10"), "christmas");
  assert.equal(occasionForSubmit("christmas", "", "2027-03-10"), "", "Christmas outside the season is dropped");
  assert.equal(occasionForSubmit("other", "  Klassen   treffen ", "2027-03-10"), "Klassen treffen");
  assert.equal(occasionForSubmit("other", "", "2027-03-10"), "other");
  assert.equal(occasionForSubmit("other", "x".repeat(200), "2027-03-10").length, OTHER_MAX);
  assert.equal(occasionForSubmit("hacked", "", "2027-03-10"), "");
  assert.equal(occasionForSubmit("", "", "2027-03-10"), "");
});

test("admin labels: known ids in German, free text as written (also older bookings)", () => {
  assert.equal(occasionLabel("christmas"), "Weihnachtsfeier");
  assert.equal(occasionLabel("proposal"), "Heiratsantrag / Verlobung");
  assert.equal(occasionLabel("other"), "Sonstiges");
  assert.equal(occasionLabel(" Firmenfeier "), "Firmenfeier");
  assert.equal(occasionLabel(""), "");
  assert.equal(occasionDisplay(null), null);
  assert.deepEqual(occasionDisplay("Klassentreffen"), { id: "text", label: "Klassentreffen", icon: "🎉" });
  assert.equal(findOccasion(" business ").id, "business");
  assert.deepEqual(occasionDisplay("family"), { id: "text", label: "family", icon: "🎉" }, "removed ids show as plain text");
  assert.equal(findOccasion("nope"), undefined);
  assert.deepEqual(occasionDisplay("<script>x</script>"), { id: "text", label: "<script>x</script>", icon: "🎉" }, "kept as text, React escapes it");
});

test("booking form uses the central list, the season and the free-text field", () => {
  const form = readFileSync("components/reservation-experience.tsx", "utf8");
  assert.match(form, /occasionOptions\(date\)/);
  assert.match(form, /occasion: occasionForSubmit\(details\.occasion, details\.occasionOther, date\)/);
  assert.match(form, /details\.occasion==="other"&&/);
  assert.match(form, /maxLength=\{OTHER_MAX\}/);
  assert.doesNotMatch(form, /<option value="birthday">/, "no hard-coded options left");
});
