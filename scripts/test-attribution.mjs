// Reservation source tracking: the ad URLs are recognised, junk is rejected in the browser and again on the
// server, the source is saved with the booking, and the admin card shows exactly what is in the database
// (admin key only). Run: npm run test:attribution
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { env } from "cloudflare:workers";
import { deriveAttribution, parseAttribution, mergeAttribution, cleanToken, validSource } from "../lib/attribution.ts";
import { captureAttribution, currentAttribution, resetAttributionMemory, decorateInternalLink, ATTRIBUTION_KEY } from "../lib/attribution-store.ts";
import { CONSENT_STORAGE_KEY } from "../lib/consent.ts";
// The new banner stores a JSON choice; "granted"/"denied" here mean marketing allowed or not.
const consentValue = (c) => JSON.stringify({ v: 2, analytics: c === "granted", marketing: c === "granted", at: Date.parse("2026-12-01T00:00:00Z") });
import { berlinMidnightUtc, parseReportQuery } from "../lib/source-report.ts";
import { createBooking } from "../lib/booking-service.ts";
import { defaultOperations } from "../lib/operations-config.ts";
import { getMarketingContent, saveMarketingContent } from "../lib/marketing-content.ts";
import { POST as book } from "../app/api/reservations/route.ts";
import { GET as sources } from "../app/api/admin/sources/route.ts";
import { primeSessions, sessionHeaders } from "./helpers/admin-session.mjs";

const FB = "https://bailamos-waldcafe.de/?utm_source=facebook&utm_medium=paid&utm_campaign=weihnachten2026";
const GA = "https://bailamos-waldcafe.de/?utm_source=google&utm_medium=cpc&utm_campaign=weihnachten2026";
const ADMIN = "test-admin-key-0123456789", STAFF = "test-staff-key-0123456789";
const noTables = { ...defaultOperations, tables: defaultOperations.tables.map((t) => ({ ...t, enabled: false })) };

test("the two ad URLs are recognised exactly", () => {
  assert.deepEqual(deriveAttribution(FB), { source: "facebook", campaign: "weihnachten2026", medium: "paid" });
  assert.deepEqual(deriveAttribution(GA), { source: "google_ads", campaign: "weihnachten2026", medium: "cpc" });
  // Same links pointing at the booking page work too.
  assert.equal(deriveAttribution(FB.replace("/?", "/reservieren?")).source, "facebook");
});

test("the Google Business Profile link is the free profile, not Google Ads", () => {
  const GBP = "https://bailamos-waldcafe.de/?utm_source=google&utm_medium=organic&utm_campaign=gbp";
  assert.deepEqual(deriveAttribution(GBP), { source: "google_business", campaign: "gbp", medium: "organic" });
  assert.equal(deriveAttribution("/?utm_source=google&utm_campaign=gbp").source, "google_business");
  assert.equal(deriveAttribution("/?utm_source=google&utm_medium=local").source, "google_business");
  // An ad click id always wins, even with a profile-like tag.
  assert.equal(deriveAttribution("/?utm_source=google&utm_medium=organic&gclid=Cj0K").source, "google_ads");
  assert.equal(deriveAttribution("/?utm_source=google&utm_medium=cpc").source, "google_ads");
  assert.equal(deriveAttribution("/?utm_source=google").source, "google_ads");
  assert.equal(validSource("google_business"), "google_business");
  assert.deepEqual(parseAttribution({ source: "google_business", campaign: "gbp", medium: "organic" }), { source: "google_business", campaign: "gbp", medium: "organic" });
});

test("click ids, referrers and other sources", () => {
  const cases = [
    ["/?fbclid=IwAR123", "", "facebook"],
    ["/?fbclid=IwAR123", "https://l.instagram.com/", "instagram"],
    ["/?utm_source=ig", "", "instagram"],
    ["/?utm_source=Instagram&utm_campaign=Story%20Dezember", "", "instagram"],
    ["/?gclid=Cj0K", "", "google_ads"],
    ["/?gbraid=0AA", "", "google_ads"],
    ["/", "https://www.google.de/", "google_organic"],
    ["/", "https://www.google.com/search?q=bailamos", "google_organic"],
    ["/", "https://m.facebook.com/", "facebook"],
    ["/", "https://www.instagram.com/", "instagram"],
    ["/", "https://www.tripadvisor.de/Restaurant", "tripadvisor.de"],
    ["/", "https://bailamos-waldcafe.de/speisekarte", "direct"],
    ["/", "http://localhost:5173/", "direct"],
    ["/", "", "direct"],
    ["/", "not a url", "direct"],
    ["/?utm_source=tripadvisor.de", "", "tripadvisor.de"],
    ["/?utm_source=newsletter", "", "direct"], // not on the allowlist and not a domain
  ];
  for (const [url, referrer, expected] of cases) assert.equal(deriveAttribution(url, referrer).source, expected, `${url} ${referrer}`);
  assert.equal(deriveAttribution("/?utm_campaign=Story%20Dezember&utm_source=ig").campaign, "story-dezember");
  assert.equal(deriveAttribution("http://[bad").source, "direct");
});

test("junk and attacks never get through", () => {
  for (const value of ["<script>alert(1)</script>", "a".repeat(65), "x\"onmouseover=1", "kampagne;DROP TABLE", "", "   ", 42, null, ["x"]]) assert.equal(cleanToken(value), null, String(value));
  assert.equal(cleanToken("  Weihnachten_2026 "), "weihnachten_2026");
  for (const value of ["javascript:alert(1)", "<b>", "bailamos-waldcafe.de", "www.bailamos-waldcafe.de", "a".repeat(70) + ".de", "localhost", 7, {}]) assert.equal(validSource(value), null, String(value));
  const evil = deriveAttribution("/?utm_source=javascript:alert(1)&utm_campaign=%3Cimg%20src%3Dx%3E&utm_medium=%22%3E");
  assert.deepEqual(evil, { source: "direct", campaign: null, medium: null });
});

test("server validation: whatever the browser sends is checked again", () => {
  assert.deepEqual(parseAttribution({ source: "facebook", campaign: "Weihnachten2026", medium: "paid" }), { source: "facebook", campaign: "weihnachten2026", medium: "paid" });
  assert.deepEqual(parseAttribution({ source: "google_ads", campaign: "<x>", medium: 5 }), { source: "google_ads", campaign: null, medium: null });
  for (const value of [null, undefined, "facebook", ["facebook"], { source: "hacker<script>" }, { source: "" }, { campaign: "x" }]) assert.equal(parseAttribution(value), null, JSON.stringify(value));
});

test("last non-direct click wins", () => {
  const fb = { source: "facebook", campaign: "a", medium: "paid" }, ga = { source: "google_ads", campaign: "b", medium: "cpc" }, direct = { source: "direct", campaign: null, medium: null };
  assert.equal(mergeAttribution(fb, direct), fb);
  assert.equal(mergeAttribution(fb, ga), ga);
  assert.equal(mergeAttribution(null, direct), direct);
});

function fakeWindow(href, referrer = "", consent = null) {
  const store = new Map(consent ? [[CONSENT_STORAGE_KEY, consentValue(consent)]] : []);
  return { location: { href }, document: { referrer }, localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }, store };
}
beforeEach(() => resetAttributionMemory());

test("browser: without consent the source stays in memory only, nothing is stored on the device", () => {
  const win = fakeWindow(FB);
  captureAttribution(win);
  win.location.href = "https://bailamos-waldcafe.de/reservieren"; // guest navigates within the visit
  captureAttribution(win);
  assert.deepEqual(currentAttribution(win), { source: "facebook", campaign: "weihnachten2026", medium: "paid" });
  assert.equal(win.store.has(ATTRIBUTION_KEY), false, "nothing in localStorage");
  resetAttributionMemory(); // a new visit (page closed)
  assert.deepEqual(currentAttribution(fakeWindow("https://bailamos-waldcafe.de/reservieren")), { source: "direct", campaign: null, medium: null });
});

test("browser: with consent it is kept for 30 days, then forgotten", () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  const win = fakeWindow(GA, "", "granted");
  captureAttribution(win, now);
  assert.match(win.store.get(ATTRIBUTION_KEY), /google_ads/);
  resetAttributionMemory();
  win.location.href = "https://bailamos-waldcafe.de/"; // direct return visit 10 days later
  assert.equal(captureAttribution(win, now + 10 * 86_400_000).source, "google_ads");
  resetAttributionMemory();
  assert.equal(currentAttribution(win, now + 31 * 86_400_000).source, "direct", "expired after 30 days");
  win.store.set(ATTRIBUTION_KEY, "{broken");
  assert.equal(currentAttribution(win, now).source, "direct");
  win.store.set(ATTRIBUTION_KEY, JSON.stringify({ source: "<script>", at: now }));
  assert.equal(currentAttribution(win, now).source, "direct", "tampered storage is ignored");
  // Consent given later in the same visit: the memory value is stored at booking time.
  resetAttributionMemory();
  const late = fakeWindow(FB, "", "denied");
  captureAttribution(late, now);
  late.store.set(CONSENT_STORAGE_KEY, consentValue("granted"));
  currentAttribution(late, now);
  assert.match(late.store.get(ATTRIBUTION_KEY), /facebook/);
  // Storage that throws (private mode) does not break anything.
  resetAttributionMemory();
  const broken = { location: { href: FB }, document: { referrer: "" }, localStorage: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } } };
  assert.equal(captureAttribution(broken, now).source, "facebook");
});

test("without consent, internal links carry the source in the URL (the site's links reload the page)", () => {
  const win = fakeWindow(FB);
  captureAttribution(win);
  const next = decorateInternalLink(win, "/reservieren");
  assert.equal(next, "https://bailamos-waldcafe.de/reservieren?bsrc=facebook&bcmp=weihnachten2026&bmed=paid");
  // The next page reads it back (validated), even though memory is gone after the reload.
  resetAttributionMemory();
  assert.deepEqual(captureAttribution(fakeWindow(next)), { source: "facebook", campaign: "weihnachten2026", medium: "paid" });
  assert.equal(decorateInternalLink(win, "https://evil.example/x"), "https://evil.example/x", "external links untouched");
  assert.equal(decorateInternalLink(win, "/api/reservations"), "/api/reservations");
  assert.equal(decorateInternalLink(win, "/admin"), "/admin");
  assert.equal(decorateInternalLink(win, "http://[bad"), "http://[bad");
  // Without campaign/medium the stale params are removed.
  resetAttributionMemory();
  const ref = fakeWindow("https://bailamos-waldcafe.de/?bcmp=old", "https://www.google.de/");
  captureAttribution(ref);
  assert.equal(decorateInternalLink(ref, "/reservieren?bcmp=x&bmed=y"), "https://bailamos-waldcafe.de/reservieren?bsrc=google_organic");
  // Direct visitors and visitors with consent (localStorage does the job) get clean links.
  resetAttributionMemory(); captureAttribution(fakeWindow("https://bailamos-waldcafe.de/"));
  assert.equal(decorateInternalLink(fakeWindow("https://bailamos-waldcafe.de/"), "/reservieren"), "/reservieren");
  resetAttributionMemory(); const ok = fakeWindow(FB, "", "granted"); captureAttribution(ok);
  assert.equal(decorateInternalLink(ok, "/reservieren"), "/reservieren");
  // Tampered carried values fall back to normal detection.
  resetAttributionMemory();
  assert.equal(captureAttribution(fakeWindow("https://bailamos-waldcafe.de/reservieren?bsrc=%3Cscript%3E")).source, "direct");
});

test("accepting cookies saves the source captured before consent (reload / later visit keeps it)", () => {
  const banner = readFileSync("components/analytics.tsx", "utf8");
  assert.match(banner, /if \(choice\.marketing\) \{[\s\S]*?currentAttribution\(window\);/);
  const capture = readFileSync("components/attribution-capture.tsx", "utf8");
  assert.match(capture, /decorateInternalLink\(window, link\.href\)/);
});

test("Berlin day boundaries and report parameters", () => {
  assert.equal(berlinMidnightUtc("2026-12-02"), "2026-12-01T23:00:00.000Z");
  assert.equal(berlinMidnightUtc("2026-07-01"), "2026-06-30T22:00:00.000Z");
  const q = (s) => parseReportQuery(new URLSearchParams(s));
  assert.deepEqual(q("from=2026-12-01&to=2026-12-31&campaign=Weihnachten2026"), { from: "2026-12-01", to: "2026-12-31", campaign: "weihnachten2026" });
  for (const bad of ["from=2026-12-31&to=2026-12-01", "from=x&to=2026-12-01", "from=2026-02-30&to=2026-03-01", "from=2025-01-01&to=2026-12-31", "from=2026-12-01&to=2026-12-02&campaign=%3Cx%3E"]) assert.throws(() => q(bad), /Zeitraum|Kampagne|Jahr/, bad);
});

const instances = [];
after(() => Promise.all(instances.map((mf) => mf.dispose())));
async function freshDb() {
  const mf = new Miniflare({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', d1Databases: ["DB"] });
  instances.push(mf);
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir(new URL("../drizzle/", import.meta.url))).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    for (const st of sql.split("--> statement-breakpoint").filter((v) => v.replace(/--.*$/gm, "").trim())) await db.prepare(st).run();
  }
  env.DB = db; env.ADMIN_API_KEY = ADMIN; env.STAFF_ADMIN_KEY = STAFF;
  await primeSessions(db);
  return db;
}
let n = 0;
const body = (extra = {}) => { n += 1; return { date: "2027-01-15", time: "19:00", guestCount: 2, tableId: "restaurant-choice", customer: { name: "Test Gast", phone: `+4917000000${String(n).padStart(2, "0")}`, email: `gast${n}@example.invalid` }, occasion: "", dietary: "", notes: "", marketingConsent: false, ...extra }; };

test("the source is saved with the booking; a retry with other source data is still the same booking", async () => {
  const db = await freshDb();
  const key = crypto.randomUUID();
  const first = await createBooking(db, body({ attribution: deriveAttribution(FB) }), key, new Date("2026-12-02T10:00:00Z"), noTables);
  const row = await db.prepare("SELECT source, utm_campaign, utm_medium FROM reservations WHERE id = ?").bind(first.reservation.id).first();
  assert.deepEqual({ ...row }, { source: "facebook", utm_campaign: "weihnachten2026", utm_medium: "paid" });
  assert.ok(!("source" in first.reservation) && !JSON.stringify(first).includes("weihnachten"), "the public booking answer carries no source data");
  const tampered = await createBooking(db, body({ attribution: { source: "<script>" } }), crypto.randomUUID(), new Date(), noTables);
  assert.equal((await db.prepare("SELECT source FROM reservations WHERE id = ?").bind(tampered.reservation.id).first()).source, null, "invalid source → unknown");
  const plain = await createBooking(db, body(), crypto.randomUUID(), new Date(), noTables);
  assert.equal((await db.prepare("SELECT source FROM reservations WHERE id = ?").bind(plain.reservation.id).first()).source, null);
});

test("end to end: booking via each ad URL, then the admin card shows exactly those rows (admin only)", async () => {
  const db = await freshDb();
  const { content, version } = await getMarketingContent(db);
  await saveMarketingContent(db, { ...content, opening: { ...content.opening, enabled: false } }, version);
  const post = (payload, ip) => book(new Request("https://bailamos-waldcafe.de/api/reservations", { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": crypto.randomUUID(), "cf-connecting-ip": ip }, body: JSON.stringify(payload) }));
  const fb = await (await post(body({ attribution: deriveAttribution(FB), guestCount: 4 }), "203.0.113.1")).json();
  const ga = await (await post(body({ attribution: deriveAttribution(GA), guestCount: 2 }), "203.0.113.2")).json();
  const direct = await (await post(body({ attribution: deriveAttribution("https://bailamos-waldcafe.de/reservieren"), guestCount: 3 }), "203.0.113.3")).json();
  assert.ok(fb.reservation && ga.reservation && direct.reservation, JSON.stringify([fb, ga, direct]));
  await db.prepare("INSERT INTO reservations (id,short_code,status,date,time,guest_count,duration_minutes,table_id,customer_name,customer_phone,customer_email,cancel_token,updated_by,created_at,updated_at) VALUES ('R-old','BLMS-OLD','completed','2026-11-28','19:00',5,120,'open-old','Alt','','','x','customer','2026-11-28T10:00:00.000Z','2026-11-28T10:00:00.000Z')").run();
  // A Business Profile booking saved before the fix (stored as google_ads) and one saved after it.
  await db.prepare("INSERT INTO reservations (id,short_code,status,date,time,guest_count,duration_minutes,table_id,customer_name,customer_phone,customer_email,cancel_token,updated_by,created_at,updated_at,source,utm_campaign,utm_medium) VALUES ('R-gbp-old','BLMS-GB1','confirmed','2026-12-20','19:00',3,120,'open-gb1','A','','','x','customer','2026-12-05T10:00:00.000Z','2026-12-05T10:00:00.000Z','google_ads','gbp','organic'),('R-gbp-new','BLMS-GB2','pending','2026-12-21','18:00',2,120,'open-gb2','B','','','x','customer','2026-12-05T11:00:00.000Z','2026-12-05T11:00:00.000Z','google_business','gbp','organic')").run();
  await db.prepare("UPDATE reservations SET status = 'confirmed' WHERE id = ?").bind(fb.reservation.id).run();
  await db.prepare("UPDATE reservations SET status = 'cancelled' WHERE id = ?").bind(ga.reservation.id).run();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
  const get = (query, key = ADMIN) => sources(new Request(`https://bailamos-waldcafe.de/api/admin/sources?${query}`, { headers: sessionHeaders("https://bailamos-waldcafe.de/", key) }));
  assert.equal((await get(`from=${today}&to=${today}`, "")).status, 401);
  assert.equal((await get(`from=${today}&to=${today}`, STAFF)).status, 403, "staff never see marketing data");
  const report = await (await get(`from=2026-11-01&to=${today}`)).json();
  const bySource = Object.fromEntries(report.rows.map((r) => [r.source, r]));
  assert.deepEqual(bySource.facebook, { source: "facebook", reservations: 1, guests: 4, confirmed: 1, confirmedGuests: 4, pending: 0, cancelled: 0 });
  assert.deepEqual(bySource.google_ads, { source: "google_ads", reservations: 1, guests: 2, confirmed: 0, confirmedGuests: 0, pending: 0, cancelled: 1 });
  assert.deepEqual(bySource.direct, { source: "direct", reservations: 1, guests: 3, confirmed: 0, confirmedGuests: 0, pending: 1, cancelled: 0 });
  assert.deepEqual(bySource.unknown, { source: "unknown", reservations: 1, guests: 5, confirmed: 1, confirmedGuests: 5, pending: 0, cancelled: 0 }, "older bookings show as unknown");
  assert.deepEqual(bySource.google_business, { source: "google_business", reservations: 2, guests: 5, confirmed: 1, confirmedGuests: 3, pending: 1, cancelled: 0 }, "old and new profile bookings count as Business Profile, not ads");
  assert.deepEqual(report.totals, { reservations: 6, guests: 19, confirmed: 3, confirmedGuests: 12, pending: 2, cancelled: 1 });
  // Cross-check against the raw table: the card shows exactly what is stored.
  const raw = await db.prepare("SELECT COUNT(*) AS n, SUM(guest_count) AS g FROM reservations").first();
  assert.deepEqual([report.totals.reservations, report.totals.guests], [raw.n, raw.g]);
  assert.deepEqual([...report.campaigns].sort((a, b) => a.campaign.localeCompare(b.campaign)), [{ campaign: "gbp", reservations: 2 }, { campaign: "weihnachten2026", reservations: 2 }]);
  const campaign = await (await get(`from=2026-11-01&to=${today}&campaign=weihnachten2026`)).json();
  assert.deepEqual(campaign.rows.map((r) => r.source).sort(), ["facebook", "google_ads"]);
  const empty = await (await get("from=2026-01-01&to=2026-01-31")).json();
  assert.deepEqual(empty.rows, []);
  assert.equal(empty.totals.reservations, 0);
  assert.equal((await get("from=bad&to=2026-01-01")).status, 400);
});

test("no source data on public pages or public APIs", async () => {
  for (const dir of ["app"]) for (const file of await readdir(dir, { recursive: true })) {
    if (!/\.(tsx?)$/.test(file) || file.startsWith("api/admin/") || file.startsWith("admin/")) continue;
    const text = readFileSync(`${dir}/${file}`, "utf8");
    assert.doesNotMatch(text, /utm_campaign|utm_medium|sourceReport|\bsource\s*,\s*utm/, `${dir}/${file}`);
  }
  assert.match(readFileSync("app/api/admin/sources/route.ts", "utf8"), /await requireAdmin\(request\)/);
});
