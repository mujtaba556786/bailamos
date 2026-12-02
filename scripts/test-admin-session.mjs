// Admin login sessions, CSRF protection, login/upload rate limits and the menu-import upload queue.
// Run: npm run test:admin-session
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { env } from "cloudflare:workers";
import { POST as login, DELETE as logout } from "../app/api/admin/session/route.ts";
import { GET as me } from "../app/api/admin/me/route.ts";
import { POST as upload } from "../app/api/admin/media/route.ts";
import { PATCH as changeReservation } from "../app/api/admin/reservations/route.ts";
import { createSession, sessionRole, tokenFromRequest, requireSameOrigin, SESSION_COOKIE, SESSION_HOURS } from "../lib/admin-session.ts";
import { adminRateLimit, ADMIN_LIMITS } from "../lib/admin-rate-limit.ts";
import { runUploads, UploadError, fallbackDishImage } from "../lib/upload-queue.ts";

const ADMIN = "new-strong-admin-key-0123456789", STAFF = "new-strong-staff-key-0123456789";
const BASE = "https://bailamos-waldcafe.de";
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
  env.DB = db; env.ADMIN_API_KEY = ADMIN; env.STAFF_ADMIN_KEY = STAFF; delete env.BUCKET;
  return db;
}
let ip = 0;
const signIn = (key, { origin = BASE, contentType = "application/json", address } = {}) => login(new Request(`${BASE}/api/admin/session`, { method: "POST", headers: { "content-type": contentType, origin, "cf-connecting-ip": address || `198.51.100.${++ip}` }, body: JSON.stringify({ key }) }));
const cookieOf = (response) => (response.headers.get("set-cookie") || "").split(";")[0];

test("login with the admin key sets an HttpOnly, Secure, SameSite=Strict __Host- cookie; the key is not in the answer", async () => {
  await freshDb();
  const response = await signIn(ADMIN);
  assert.equal(response.status, 200);
  const header = response.headers.get("set-cookie");
  assert.match(header, /^__Host-bailamos_admin=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200$/);
  const body = await response.json();
  assert.deepEqual(body, { ok: true, role: "admin" });
  assert.ok(!JSON.stringify(body).includes(ADMIN));
  const who = await me(new Request(`${BASE}/api/admin/me`, { headers: { cookie: cookieOf(response) } }));
  assert.equal((await who.json()).role, "admin");
  const staff = await signIn(STAFF);
  assert.equal((await staff.json()).role, "staff");
});

test("wrong, empty, oversized or cross-site logins are refused; 10 wrong keys lock the visitor out", async () => {
  await freshDb();
  assert.equal((await signIn("wrong-key-wrong-key-wrong")).status, 401);
  assert.equal((await signIn("")).status, 400);
  assert.equal((await signIn("x".repeat(201))).status, 400);
  assert.equal((await signIn(ADMIN, { origin: "https://evil.example" })).status, 403, "cross-site login blocked");
  assert.equal((await signIn(ADMIN, { contentType: "text/plain" })).status, 415);
  for (let i = 0; i < 10; i++) await signIn(`wrong-key-number-${i}-padding`, { address: "203.0.113.50" });
  const locked = await signIn(ADMIN, { address: "203.0.113.50" });
  assert.equal(locked.status, 429, "even the right key waits after 10 wrong tries");
});

test("login attempts are rate limited per visitor (20/hour)", async () => {
  await freshDb();
  assert.equal(ADMIN_LIMITS.login, 20);
  let last;
  for (let i = 0; i < 21; i++) last = await signIn(ADMIN, { address: "203.0.113.77" });
  assert.equal(last.status, 429);
});

test("a key shorter than 20 characters is refused even when it is the configured one (forces rotation)", async () => {
  await freshDb();
  env.ADMIN_API_KEY = "short-old-key"; env.STAFF_ADMIN_KEY = "";
  assert.equal((await signIn("short-old-key")).status, 401);
  env.ADMIN_API_KEY = ADMIN;
});

test("admin routes need a valid, unexpired session; logout ends it on the server", async () => {
  const db = await freshDb();
  const get = (cookie) => me(new Request(`${BASE}/api/admin/me`, { headers: cookie ? { cookie } : {} }));
  assert.equal((await get()).status, 401, "no cookie");
  assert.equal((await get(`${SESSION_COOKIE}=${"a".repeat(64)}`)).status, 401, "unknown token");
  assert.equal((await get(`${SESSION_COOKIE}=not-hex`)).status, 401, "malformed token");
  assert.equal((await get(`other=1; ${SESSION_COOKIE}=`)).status, 401, "empty token");
  const cookie = cookieOf(await signIn(ADMIN));
  assert.equal((await get(`theme=dark; ${cookie}`)).status, 200, "found among other cookies");
  const out = await logout(new Request(`${BASE}/api/admin/session`, { method: "DELETE", headers: { cookie, origin: BASE } }));
  assert.match(out.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await get(cookie)).status, 401, "session deleted on the server");
  assert.equal((await logout(new Request(`${BASE}/api/admin/session`, { method: "DELETE", headers: { origin: "https://evil.example" } }))).status, 403);
  // Expiry: a session older than 12 hours no longer works.
  const old = await createSession(db, "admin", new Date(Date.now() - (SESSION_HOURS * 3600 + 60) * 1000));
  assert.equal((await get(`${SESSION_COOKIE}=${old}`)).status, 401);
  assert.equal(await sessionRole(db, new Request(BASE, { headers: { cookie: `${SESSION_COOKIE}=${old}` } })), null);
  assert.equal(tokenFromRequest(new Request(BASE)), "");
});

test("CSRF: changes need a same-origin request; reads work without Origin", async () => {
  await freshDb();
  const cookie = cookieOf(await signIn(ADMIN));
  const patch = (headers) => changeReservation(new Request(`${BASE}/api/admin/reservations`, { method: "PATCH", headers: { cookie, "content-type": "application/json", ...headers }, body: JSON.stringify({ id: "R-x", status: "confirmed", version: 0 }) }));
  assert.equal((await patch({ origin: "https://evil.example" })).status, 403, "foreign Origin");
  assert.equal((await patch({ "sec-fetch-site": "cross-site" })).status, 403, "cross-site without Origin");
  assert.equal((await patch({})).status, 403, "no Origin, no Sec-Fetch-Site");
  assert.notEqual((await patch({ origin: BASE })).status, 403, "own origin passes the CSRF check");
  assert.notEqual((await patch({ "sec-fetch-site": "same-origin" })).status, 403);
  assert.doesNotThrow(() => requireSameOrigin(new Request(BASE, { method: "GET" })));
});

test("uploads: signed-in admins may upload 300 per hour (a 150-photo import fits); public limits unchanged", async () => {
  const db = await freshDb();
  assert.equal(ADMIN_LIMITS.upload, 300);
  assert.equal(ADMIN_LIMITS.booking, 8, "public booking limit stays strict");
  assert.equal(ADMIN_LIMITS.lookup, 30); assert.equal(ADMIN_LIMITS.cancel, 20);
  const req = new Request(BASE, { headers: { "cf-connecting-ip": "203.0.113.9" } });
  const now = Date.now();
  for (let i = 0; i < 150; i++) await adminRateLimit(db, req, "upload", now);
  for (let i = 150; i < 300; i++) await adminRateLimit(db, req, "upload", now);
  await assert.rejects(adminRateLimit(db, req, "upload", now), (e) => e.status === 429);
  // The media route checks the session first, then the limit.
  assert.equal((await upload(new Request(`${BASE}/api/admin/media`, { method: "POST", headers: { origin: BASE, "content-type": "image/png" }, body: "x" }))).status, 401);
  const cookie = cookieOf(await signIn(ADMIN, { address: "203.0.113.9" }));
  env.BUCKET = {};
  const limited = await upload(new Request(`${BASE}/api/admin/media`, { method: "POST", headers: { cookie, origin: BASE, "content-type": "image/png", "cf-connecting-ip": "203.0.113.9" }, body: "x" }));
  assert.equal(limited.status, 429);
  delete env.BUCKET;
});

test("upload queue: at most 3 at a time, progress counter, stops cleanly on 429 and resumes without re-uploading", async () => {
  const files = Array.from({ length: 68 }, (_, i) => ({ name: `dish-${i}.jpg` }));
  const done = new Map(), progress = [];
  let inFlight = 0, maxInFlight = 0, calls = 0;
  const slow = (fail) => async (file) => {
    calls += 1; inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 2));
    inFlight -= 1;
    if (fail(file)) throw new UploadError("Zu viele Uploads in kurzer Zeit.", 429);
    return `/api/media/${file.name}`;
  };
  const first = await runUploads(files, (f) => f.name, slow((f) => f.name === "dish-40.jpg"), done, { concurrency: 3, onProgress: (d, t) => progress.push(`${d}/${t}`) });
  assert.equal(first.stopped, true);
  assert.equal(first.total, 68);
  assert.ok(first.uploaded >= 38 && first.uploaded < 68, `uploaded ${first.uploaded}`);
  assert.match(first.error, /Zu viele Uploads/);
  assert.ok(maxInFlight <= 3, `max ${maxInFlight} at once`);
  assert.equal(progress[0], "0/68");
  const uploadedBefore = done.size, callsBefore = calls;
  const second = await runUploads(files, (f) => f.name, slow(() => false), done, { concurrency: 3, onProgress: (d, t) => progress.push(`${d}/${t}`) });
  assert.deepEqual({ uploaded: second.uploaded, total: second.total, stopped: second.stopped }, { uploaded: 68, total: 68, stopped: false });
  assert.equal(calls - callsBefore, 68 - uploadedBefore, "only the missing ones were uploaded");
  assert.equal(progress.at(-1), "68/68");
  // Same file twice counts once; empty list; non-Error failure.
  const dup = await runUploads([{ name: "a" }, { name: "a" }], (f) => f.name, async () => "/u", new Map());
  assert.equal(dup.total, 1);
  assert.deepEqual(await runUploads([], (f) => f.name, async () => "/u", new Map()), { uploaded: 0, total: 0, stopped: false, error: null });
  const odd = await runUploads([{ name: "b" }], (f) => f.name, async () => { throw "boom"; }, new Map());
  assert.equal(odd.error, "Upload fehlgeschlagen.");
});

test("a new dish without a photo gets its category image (or the logo)", () => {
  assert.equal(fallbackDishImage({ image: "/category-images/sopas.jpg" }), "/category-images/sopas.jpg");
  assert.equal(fallbackDishImage({ image: "https://evil.example/x.jpg" }), "/bailamos-logo.webp");
  assert.equal(fallbackDishImage({}), "/bailamos-logo.webp");
  assert.equal(fallbackDishImage(undefined), "/bailamos-logo.webp");
});
