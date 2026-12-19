// SEO service areas, admin checkbox logic, areaServed and JSON-LD escaping. Run: npm run test:seo
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { serviceAreaOptions, isServiceArea, cleanServiceAreas, toggleServiceArea, areaServedJsonLd } from "../lib/service-areas.ts";
import { defaultSeo, saveSeoContent, getSeoContent } from "../lib/seo-content.ts";
import { berlinDate } from "../lib/booking-policy.ts";
import { safeJsonLd } from "../lib/json-ld.ts";

const four = ["Brandenburg an der Havel", "Potsdam", "Havelland", "Werder (Havel)"];
const all = [...four, "Berlin", "Land Brandenburg"];

test("the allowed list has the six places, including Berlin and the state", () => {
  assert.deepEqual([...serviceAreaOptions], all);
  for (const area of all) assert.equal(isServiceArea(area), true);
  assert.equal(isServiceArea("Hamburg"), false);
  assert.equal(isServiceArea("potsdam"), false);
});

test("loading drops stored areas that are no longer allowed and keeps list order", () => {
  assert.deepEqual(cleanServiceAreas(["Werder (Havel)", "Hamburg", " Potsdam ", "Potsdam", "Berlin", "Atlantis", ""]), { kept: ["Potsdam", "Werder (Havel)", "Berlin"], dropped: ["Hamburg", "Atlantis"] });
  assert.deepEqual(cleanServiceAreas([]), { kept: [], dropped: [] });
});

test("checkboxes build the list only from allowed, checked places", () => {
  assert.deepEqual(toggleServiceArea(["Brandenburg an der Havel"], "Potsdam", true), ["Brandenburg an der Havel", "Potsdam"]);
  assert.deepEqual(toggleServiceArea(["Brandenburg an der Havel", "Potsdam"], "Brandenburg an der Havel", false), ["Potsdam"]);
  // A hidden stored place is never carried along by a checkbox change.
  assert.deepEqual(toggleServiceArea(["Hamburg", "Potsdam"], "Havelland", true), ["Potsdam", "Havelland"]);
});

test("areaServed: towns and Berlin as City, Havelland as AdministrativeArea, the state as State; unknown skipped", () => {
  assert.deepEqual(areaServedJsonLd([...all, "Hamburg"]), [
    { "@type": "City", name: "Brandenburg an der Havel" },
    { "@type": "City", name: "Potsdam" },
    { "@type": "AdministrativeArea", name: "Havelland" },
    { "@type": "City", name: "Werder (Havel)" },
    { "@type": "City", name: "Berlin" },
    { "@type": "State", name: "Brandenburg" },
  ]);
});

test("JSON-LD text cannot close the script tag", () => {
  const out = safeJsonLd({ description: "</script><script>alert(1)</script>", x: `a${String.fromCharCode(0x2028)}b` });
  assert.equal(out.includes("</script>"), false);
  assert.equal(out.includes("<"), false);
  assert.match(out, /\\u003c\/script>/);
  assert.match(out, /\\u2028/);
  assert.deepEqual(JSON.parse(out).description, "</script><script>alert(1)</script>");
});

const mf = new Miniflare({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', d1Databases: ["DB"] });
after(() => mf.dispose());
let ready;
const database = () => (ready ??= (async () => {
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    for (const statement of sql.split("--> statement-breakpoint").filter((value) => value.trim())) await db.prepare(statement).run();
  }
  return db;
})());
const withAreas = (areas) => ({ ...structuredClone(defaultSeo), serviceAreas: areas });

test("saving succeeds with all six areas, Berlin included, and Berlin stays Berlin when read", async () => {
  const db = await database();
  const saved = await saveSeoContent(db, withAreas(all), 0);
  assert.equal(saved.version, 1);
  assert.deepEqual((await getSeoContent(db)).content.serviceAreas, all);
});

test("saving still refuses unknown places and an empty list", async () => {
  const db = await database();
  await assert.rejects(saveSeoContent(db, withAreas(["Brandenburg an der Havel", "Hamburg"]), 1), (e) => e.code === "INVALID_SEO" && e.status === 400 && /Hamburg/.test(e.message) && /Berlin/.test(e.message));
  await assert.rejects(saveSeoContent(db, withAreas(["Atlantis"]), 1), { code: "INVALID_SEO" });
  await assert.rejects(saveSeoContent(db, withAreas([]), 1), { code: "INVALID_SEO" });
});

test("place names in keywords and brand text are accepted", async () => {
  const db = await database();
  const content = withAreas(four);
  content.keywords = { de: "Mexikanisch essen nahe Potsdam, Tacos Werder (Havel)", en: "Mexican food near Potsdam" };
  content.brandSummary = { de: "Gut erreichbar aus Potsdam und dem Havelland.", en: "Easy to reach from Potsdam." };
  const saved = await saveSeoContent(db, content, 1);
  assert.equal(saved.content.brandSummary.de, "Gut erreichbar aus Potsdam und dem Havelland.");
});

// Like the live record: Silvester texts, saved before planned texts existed (no "scheduled" key).
const silvester = () => {
  const content = structuredClone(defaultSeo);
  delete content.scheduled;
  content.pages.home.description = { de: "Silvester mit DJ Deddy am 31.12. – Tickets sichern!", en: "New Year's Eve with DJ Deddy on 31 Dec – get your tickets!" };
  content.pages.events = { title: { de: "Silvester 2026 mit DJ Deddy | Bailamos Brandenburg", en: "New Year's Eve 2026 with DJ Deddy | Bailamos Brandenburg" }, description: { de: "Silvester 2026 mit 3-Gänge-Menü.", en: "New Year's Eve 2026 with a 3-course menu." } };
  return content;
};
async function storeRaw(db, content) {
  await db.prepare("DELETE FROM seo_content").run();
  await db.prepare("INSERT INTO seo_content(id,content_json,version,updated_at) VALUES('primary',?,1,'x')").bind(JSON.stringify(content)).run();
}

test("the saved Silvester texts stay until 31 Dec and the January texts start on 1 Jan 2027", async () => {
  const db = await database(), live = silvester();
  await storeRaw(db, live);
  for (const day of ["2026-12-19", "2026-12-31"]) {
    const { content } = await getSeoContent(db, day);
    assert.deepEqual(content.pages, live.pages, day);
    assert.equal(content.scheduled.from, "2027-01-01");
  }
  for (const day of ["2027-01-01", "2027-06-15"]) {
    const { content, source } = await getSeoContent(db, day);
    assert.equal(source, "saved");
    assert.deepEqual(content.pages.home.description, {
      de: "Mexikanisches Restaurant & Cocktailbar in Brandenburg an der Havel: Tacos, Fajitas & 100+ Cocktails. Täglich 12–22 Uhr, kostenlose Parkplätze. Jetzt reservieren!",
      en: "Mexican restaurant & cocktail bar in Brandenburg an der Havel: tacos, fajitas & 100+ cocktails. Open daily 12–10 pm, free parking. Book your table now!",
    });
    assert.deepEqual(content.pages.events, {
      title: { de: "Feiern im Bailamos: Geburtstage & Firmenfeiern | Brandenburg", en: "Birthdays & Company Parties at Bailamos | Brandenburg" },
      description: {
        de: "Geburtstag, Firmenfeier oder Teamessen im Bailamos Waldcafé: Gruppen bis 24 Personen online buchbar, größere Gruppen per Anruf. Mexikanisch feiern!",
        en: "Birthday, company party or team dinner at Bailamos Waldcafé: groups of up to 24 can book online, larger groups by phone. Celebrate Mexican style!",
      },
    });
    // Everything else stays as saved.
    assert.deepEqual([content.pages.home.title, content.pages.menu, content.pages.reservation], [live.pages.home.title, live.pages.menu, live.pages.reservation]);
    assert.doesNotMatch(JSON.stringify(content), /Silvester|New Year|DJ Deddy/);
  }
});

test("the switch happens at midnight in Berlin, not at midnight UTC", async () => {
  const db = await database();
  await storeRaw(db, silvester());
  const title = async (instant) => (await getSeoContent(db, berlinDate(new Date(instant)))).content.pages.events.title.de;
  assert.match(await title("2026-12-31T22:59:59Z"), /^Silvester 2026/); // 23:59:59 in Berlin
  assert.match(await title("2026-12-31T23:00:00Z"), /^Feiern im Bailamos/); // 00:00:00 in Berlin
});

test("without a database the January texts start on the same day", async () => {
  assert.deepEqual((await getSeoContent(undefined, "2026-12-31")).content.pages, defaultSeo.pages);
  assert.match((await getSeoContent(undefined, "2027-01-01")).content.pages.events.title.de, /^Feiern im Bailamos/);
});

test("planned texts are edited in the admin, and edits after the switch are not overwritten", async () => {
  const db = await database();
  await storeRaw(db, silvester());
  const draft = (await getSeoContent(db, "2026-12-20")).content;
  draft.scheduled.eventsTitle.de = "Feste im Bailamos | Brandenburg";
  await saveSeoContent(db, draft, 1, "2026-12-20");
  assert.match((await getSeoContent(db, "2026-12-31")).content.pages.events.title.de, /^Silvester 2026/);
  const january = (await getSeoContent(db, "2027-01-02")).content;
  assert.equal(january.pages.events.title.de, "Feste im Bailamos | Brandenburg");
  assert.equal(january.scheduled, null);
  january.pages.events.title.de = "Frühling im Bailamos";
  await saveSeoContent(db, january, 2, "2027-03-01");
  assert.equal((await getSeoContent(db, "2027-03-02")).content.pages.events.title.de, "Frühling im Bailamos");
  // Empty or broken planned texts are refused, so the switch can never publish a blank title.
  for (const broken of [{ ...draft.scheduled, eventsTitle: { de: "", en: "x" } }, { ...draft.scheduled, from: "1.1.2027" }, "x"])
    await assert.rejects(saveSeoContent(db, { ...draft, scheduled: broken }, 3, "2026-12-20"), { code: "INVALID_SEO" });
});
