// Badges in the admin reservation list (🎂 💍 🥗 📝 ⚠️). Run: npm run test:reservation-badges
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BADGE_TONES, LARGE_GROUP, actionReasons, dietaryNeed, meaningful, notePreview, reservationBadges } from "../lib/reservation-badges.ts";
import { contrastRatio } from "../lib/admin-reservation-ui.ts";

const kinds = (r) => reservationBadges(r).map((b) => b.kind);
const codes = (r) => actionReasons(r).map((x) => x.code);

test("empty, 'Nein', 'Keine', '-' and friends are not a note", () => {
  for (const v of ["", "  ", null, undefined, "Nein", "nein.", "Keine", "kein", "-", "--", "–", "no", "None", "nichts", "keine Wünsche", "Keine Anmerkungen", "n/a"]) assert.equal(meaningful(v), "", String(v));
  assert.equal(meaningful("  Bitte   Fensterplatz "), "Bitte Fensterplatz");
  assert.deepEqual(kinds({ notes: "Nein", guest_count: 2 }), []);
});

test("occasion field and notes give birthday and anniversary badges", () => {
  assert.deepEqual(kinds({ occasion: "birthday", guest_count: 4 }), ["birthday"]);
  assert.deepEqual(kinds({ occasion: "anniversary", guest_count: 2 }), ["anniversary"]);
  assert.ok(kinds({ notes: "Meine Frau wird 40!" }).includes("birthday"));
  assert.ok(kinds({ notes: "It's my husband's birthday" }).includes("birthday"));
  assert.ok(kinds({ notes: "Unser 10. Hochzeitstag" }).includes("anniversary"));
});

test("dietary: field values, diet words in notes, but not 'keine Allergien'", () => {
  assert.equal(dietaryNeed({ dietary: "vegan" }), "Vegan");
  assert.equal(dietaryNeed({ dietary: "vegetarian" }), "Vegetarisch");
  assert.equal(dietaryNeed({ dietary: "glutenfrei bitte" }), "glutenfrei bitte");
  assert.equal(dietaryNeed({ notes: "Eine Person hat eine Nussallergie" }), "siehe Hinweis");
  assert.equal(dietaryNeed({ notes: "Laktoseintoleranz" }), "siehe Hinweis");
  assert.equal(dietaryNeed({ notes: "Wir haben keinerlei Allergien und freuen uns" }), "");
  assert.equal(dietaryNeed({ notes: "No allergies, thanks" }), "");
  assert.equal(dietaryNeed({ dietary: "-", notes: "" }), "");
  // The real booking from 04.12.: vegan + a friendly note → 🥗 and 📝, nothing to do.
  assert.deepEqual(kinds({ dietary: "vegan", notes: "Wir haben keinerlei Allergien und freuen uns darauf die mexikanische Küche probieren zu dürfen", guest_count: 2 }), ["dietary", "note"]);
});

test("⚠️ action: questions, table wishes without a table, small children, large groups", () => {
  assert.deepEqual(codes({ notes: "Sind Hunde erlaubt?" }), ["question"]);
  assert.deepEqual(codes({ notes: "Darf ich meinen Hund mitbringen" }), ["question"]);
  assert.deepEqual(codes({ notes: "Gerne am Fenster", table_id: "" }), ["table"]);
  assert.deepEqual(codes({ notes: "Gerne am Fenster", table_id: "restaurant-choice" }), ["table"]);
  assert.deepEqual(codes({ notes: "Gerne am Fenster", table_id: "t08" }), [], "table already assigned");
  assert.deepEqual(codes({ notes: "Wir kommen mit Baby, bitte Kinderstuhl" }), ["child"]);
  assert.deepEqual(codes({ notes: "We need a high chair" }), ["child"]);
  assert.deepEqual(codes({ guest_count: LARGE_GROUP }), ["group"]);
  assert.deepEqual(codes({ guest_count: LARGE_GROUP - 1 }), []);
  assert.deepEqual(codes({ guest_count: null, notes: null }), []);
  const many = reservationBadges({ notes: "Habt ihr einen Kinderstuhl? Gerne Terrasse.", guest_count: 10 });
  const action = many.find((b) => b.kind === "action");
  assert.equal(action.label, "Frage · Tischwunsch · Kinderstuhl · 10 Gäste");
  assert.match(action.title, /Große Gruppe \(10 Gäste\)/);
});

test("the real large group from 03.12. (10 guests, no note) shows only ⚠️", () => {
  assert.deepEqual(kinds({ occasion: "", dietary: "", notes: "", guest_count: 10, table_id: "" }), ["action"]);
});

test("note preview is short, the full note is in the badge title", () => {
  const long = "Wir feiern den Abschied unserer Kollegin und würden uns über einen ruhigen Tisch sehr freuen, danke!";
  assert.equal(notePreview(long).length, 70);
  assert.ok(notePreview(long).endsWith("…"));
  assert.equal(notePreview("Kurz"), "Kurz");
  assert.equal(notePreview("-"), "");
  assert.equal(reservationBadges({ notes: long }).find((b) => b.kind === "note").title, long);
});

test("new occasions get their own badge; a proposal also gets ⚠️", () => {
  const badge = (occasion) => reservationBadges({ occasion }).find((b) => b.kind === "occasion");
  assert.deepEqual([badge("christmas").icon, badge("christmas").label], ["🎄", "Weihnachtsfeier"]);
  assert.deepEqual([badge("business").icon, badge("business").label], ["💼", "Firmenfeier / Geschäftsessen"]);
  assert.equal(badge("other").label, "Sonstiges");
  assert.deepEqual([badge("Klassentreffen").icon, badge("Klassentreffen").label], ["🎉", "Klassentreffen"], "Sonstiges: the guest's own words");
  assert.equal(badge("birthday"), undefined, "birthday keeps its own 🎂 badge");
  assert.deepEqual(codes({ occasion: "proposal" }), ["proposal"]);
  assert.deepEqual(codes({ notes: "Ich möchte meiner Freundin einen Heiratsantrag machen" }), ["proposal"]);
  assert.match(reservationBadges({ occasion: "proposal" }).find((b) => b.kind === "action").title, /diskreten Tisch/);
  assert.deepEqual(kinds({ occasion: "proposal", guest_count: 2 }), ["occasion", "action"]);
});

test("guest text is never interpreted: HTML stays text, nothing injected", () => {
  const evil = '<img src=x onerror=alert(1)> Geburtstag';
  const badges = reservationBadges({ notes: evil });
  assert.equal(badges.find((b) => b.kind === "note").title, evil, "kept verbatim as text; React escapes it");
  const ui = readFileSync("components/admin-reservation-badges.tsx", "utf8");
  assert.doesNotMatch(ui, /dangerouslySetInnerHTML|innerHTML/);
});

test("badge colours have at least 4.5:1 contrast", () => {
  for (const [kind, tone] of Object.entries(BADGE_TONES)) {
    assert.ok(contrastRatio(tone.text, tone.background) >= 4.5, `${kind}: ${contrastRatio(tone.text, tone.background).toFixed(2)}`);
    assert.ok(tone.className.includes(tone.text) && tone.className.includes(tone.background), kind);
  }
});

test("wired into the admin list and the opened reservation", () => {
  const page = readFileSync("app/admin/page.tsx", "utf8");
  assert.match(page, /<ReservationBadges item=\{item\}\/>/);
  assert.match(page, /<ReservationActions item=\{selected\}\/>/);
});
