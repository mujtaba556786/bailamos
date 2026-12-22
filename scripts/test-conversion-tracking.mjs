// Reservation conversion tracking: `reservation_success` reaches the dataLayer exactly once, only after the
// reservation API confirmed a booking, with the reservation id and nothing personal. Also checks the CSP
// additions for Google Ads / Meta and that the API answer carries the id. Run: npm run test:conversion-tracking
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { env } from "cloudflare:workers";
import { successfulReservationId, trackReservationSuccess } from "../lib/conversion-tracking.ts";
// GTM loaded after consent (the queue before consent is covered in scripts/test-consent.mjs).
const ready = (extra = {}) => ({ __bailamosTagsReady: true, ...extra });
import { getMarketingContent, saveMarketingContent } from "../lib/marketing-content.ts";
import { POST } from "../app/api/reservations/route.ts";

const ID = "R-1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const ok = (id = ID) => ({ ok: true, replayed: false, reservation: { id, shortCode: "AB12", status: "pending" }, cancellationToken: "x" });

test("success: the event is pushed once, with only the event name and the reservation id", () => {
  const win = ready();
  assert.equal(trackReservationSuccess(successfulReservationId(true, ok()), 2, win), true);
  assert.deepEqual(win.dataLayer, [{ event: "reservation_success", reservation_id: ID, guests: 2, value: 1, currency: "EUR" }]);
  assert.deepEqual(Object.keys(win.dataLayer[0]).sort(), ["currency", "event", "guests", "reservation_id", "value"], "no personal data, only allowlisted fields");
});

test("a retried request returning the same reservation does not push a second time", () => {
  const win = ready();
  trackReservationSuccess(successfulReservationId(true, ok()), 2, win);
  assert.equal(trackReservationSuccess(successfulReservationId(true, { ...ok(), replayed: true }), 2, win), false);
  assert.equal(win.dataLayer.length, 1);
  const other = "R-00000000-0000-4000-8000-000000000001";
  assert.equal(trackReservationSuccess(successfulReservationId(true, ok(other)), 2, win), true, "a different reservation counts");
  assert.equal(win.dataLayer.length, 2);
});

test("an existing dataLayer (GTM already loaded) is kept and appended to", () => {
  const existing = [{ "gtm.start": 1, event: "gtm.js" }];
  const win = ready({ dataLayer: existing });
  trackReservationSuccess(ID, 2, win);
  assert.equal(win.dataLayer, existing);
  assert.equal(existing.length, 2);
});

test("error paths never produce an id: HTTP errors, validation errors, missing or malformed data", () => {
  const cases = [
    [false, ok()],                                                     // HTTP 4xx/5xx
    [false, { error: "Bitte wählen Sie ein gültiges Datum.", code: "INVALID_DATE" }],
    [true, { error: "Zu viele Reservierungen", code: "TOO_MANY_REQUESTS" }],
    [true, { ...ok(), error: "unexpected" }],
    [true, { ...ok(), ok: false }],
    [true, { reservation: { id: ID } }],                               // no ok flag
    [true, { ok: true }],                                              // no reservation
    [true, { ok: true, reservation: { id: 42 } }],
    [true, { ok: true, reservation: { id: "max@example.com" } }],      // never forward anything that is not an id
    [true, { ok: true, reservation: { id: "R-not-a-uuid" } }],
    [true, null],
    [true, "OK"],
  ];
  const win = {};
  for (const [httpOk, result] of cases) {
    assert.equal(successfulReservationId(httpOk, result), null, JSON.stringify(result));
    assert.equal(trackReservationSuccess(successfulReservationId(httpOk, result), 2, win), false);
  }
  assert.equal(win.dataLayer, undefined, "nothing was pushed at all");
});

test("without a browser window nothing happens (server rendering)", () => {
  assert.equal(trackReservationSuccess(ID, 2, undefined), false);
  assert.equal(trackReservationSuccess(ID), false);
  assert.equal(trackReservationSuccess("not-an-id", 2, {}), false);
});

test("the booking form fires the event only in the success branch, once, and the site adds no gtag.js / fbq", async () => {
  const source = readFileSync("components/reservation-experience.tsx", "utf8");
  const calls = source.match(/trackReservationSuccess\(/g) || [];
  assert.equal(calls.length, 1, "exactly one call");
  const submit = source.slice(source.indexOf("async function submit("), source.indexOf("async function copyLink("));
  const trySuccess = submit.slice(submit.indexOf("setStep(3)"), submit.indexOf("} catch"));
  assert.match(trySuccess, /trackReservationSuccess\(successfulReservationId\(response\.ok, result\), guests\)/, "called right after the confirmed booking");
  assert.doesNotMatch(submit.slice(submit.indexOf("} catch")), /trackReservationSuccess/, "never in catch/finally");
  assert.doesNotMatch(source.slice(0, source.indexOf("async function submit(")), /trackReservationSuccess\(/, "not in the large-group / slot-loading code");
  for (const dir of ["app", "components", "lib"]) {
    for (const file of await readdir(dir, { recursive: true })) {
      if (!/\.(tsx?|mjs)$/.test(file)) continue;
      const text = readFileSync(`${dir}/${file}`, "utf8");
      assert.doesNotMatch(text, /\bfbq\(|fbevents\.js|googleadservices\.com\/pagead\/conversion/, `${dir}/${file} must not load Meta/Ads tags directly (GTM does)`);
    }
  }
});

test("CSP: exactly the requested Google Ads / Meta hosts were added, nothing broader", () => {
  const source = readFileSync("middleware.ts", "utf8");
  const block = source.slice(source.indexOf("'Content-Security-Policy':["), source.indexOf("].join('; ')"));
  const directives = Object.fromEntries([...block.matchAll(/"([a-z-]+) ([^"]*)"/g)].map(([, name, value]) => [name, value.split(" ")]));
  assert.deepEqual(directives["script-src"], ["'self'", "'unsafe-inline'", "https://www.googletagmanager.com", "https://connect.facebook.net", "https://www.googleadservices.com", "https://googleads.g.doubleclick.net"]);
  assert.deepEqual(directives["connect-src"], ["'self'", "https://www.google-analytics.com", "https://analytics.google.com", "https://*.analytics.google.com", "https://*.google-analytics.com", "https://www.googletagmanager.com", "https://*.googletagmanager.com",
    "https://www.facebook.com", "https://connect.facebook.net", "https://www.google.com", "https://google.com", "https://www.google.de", "https://googleads.g.doubleclick.net", "https://www.googleadservices.com", "https://*.doubleclick.net", "https://pagead2.googlesyndication.com"]);
  assert.deepEqual(directives["frame-src"], ["https://www.googletagmanager.com", "https://td.doubleclick.net"]);
  assert.deepEqual(directives["default-src"], ["'self'"]);
  assert.deepEqual(directives["object-src"], ["'none'"]);
  assert.ok(!block.includes("'unsafe-eval'") && !/\s\*[\s"]/.test(block), "no unsafe-eval, no bare wildcard");
});

const instances = [];
after(() => Promise.all(instances.map((mf) => mf.dispose())));

test("the reservation API answers a successful booking with the reservation id; errors carry none", async () => {
  const mf = new Miniflare({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', d1Databases: ["DB"] });
  instances.push(mf);
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    for (const statement of sql.split("--> statement-breakpoint").filter((value) => value.replace(/--.*$/gm, "").trim())) await db.prepare(statement).run();
  }
  env.DB = db;
  globalThis.__mails = [];
  const { content, version } = await getMarketingContent(db);
  await saveMarketingContent(db, { ...content, opening: { ...content.opening, enabled: false } }, version);
  const request = (body, key = crypto.randomUUID()) => new Request("https://bailamos-waldcafe.de/api/reservations", { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key, "cf-connecting-ip": "203.0.113.7" }, body: JSON.stringify(body) });
  const booking = { date: "2027-01-15", time: "19:00", guestCount: 2, tableId: "restaurant-choice", customer: { name: "Test Gast", phone: "+491700000001", email: "gast@example.invalid" }, occasion: "", dietary: "", notes: "", marketingConsent: false, website: "" };
  const key = crypto.randomUUID();
  const response = await POST(request(booking, key));
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  const id = successfulReservationId(response.ok, result);
  assert.match(id, /^R-[0-9a-f-]{36}$/);
  // The same request again (network retry) returns the same id, so the client does not count it twice.
  const replay = await POST(request(booking, key));
  assert.equal(successfulReservationId(replay.ok, await replay.json()), id);
  // Validation error and honeypot: no id.
  const invalid = await POST(request({ ...booking, date: "2020-01-01" }));
  assert.equal(successfulReservationId(invalid.ok, await invalid.json()), null);
  const bot = await POST(request({ ...booking, website: "spam" }));
  assert.equal(bot.status, 400);
  assert.equal(successfulReservationId(bot.ok, await bot.json()), null);
});
