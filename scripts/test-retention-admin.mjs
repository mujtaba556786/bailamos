// Admin clean-up for the 3-month storage limit: owner key only, GET counts, POST clears, reminder wording.
// Real D1 (Miniflare, in memory) with all migrations. Run: npm run test:retention
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { env } from "cloudflare:workers";
import { GET, POST } from "../app/api/admin/retention/route.ts";
import { retentionReminderText } from "../lib/reservation-retention-ui.ts";
import { retentionCutoff } from "../lib/reservation-retention.ts";
import { berlinDate } from "../lib/booking-policy.ts";
import { primeSessions, sessionHeaders } from "./helpers/admin-session.mjs";

const ADMIN = "test-admin-key-0123456789", STAFF = "test-staff-key-0123456789";
const instances = [];
after(() => Promise.all(instances.map((mf) => mf.dispose())));

async function freshDb() {
  const mf = new Miniflare({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', d1Databases: ["DB"] });
  instances.push(mf);
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    for (const statement of sql.split("--> statement-breakpoint").filter((value) => value.trim())) await db.prepare(statement).run();
  }
  env.DB = db; env.ADMIN_API_KEY = ADMIN; env.STAFF_ADMIN_KEY = STAFF;
  await primeSessions(db);
  return db;
}
const add = (db, id, date) => db.prepare(`INSERT INTO reservations (id,status,date,time,guest_count,table_id,customer_name,customer_phone,customer_email,notes,created_at,updated_at)
  VALUES (?,'confirmed',?,'18:00',2,'t1','Gast','+49 1','g@example.test','Notiz','2026-01-01','2026-01-01')`).bind(id, date).run();
const call = (handler, method, key = ADMIN) => handler(new Request("http://test/api/admin/retention", { method, headers: sessionHeaders("http://test/api/admin/retention", key) }));
const shift = (days) => { const d = new Date(`${berlinDate()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

test("only the owner key may count or clear; staff and wrong keys are refused", async () => {
  await freshDb();
  assert.equal((await call(GET, "GET", STAFF)).status, 403);
  assert.equal((await call(POST, "POST", STAFF)).status, 403);
  assert.equal((await call(GET, "GET", "wrong")).status, 401);
});

test("GET only counts, POST clears old rows and leaves recent ones", async () => {
  const db = await freshDb();
  const cutoff = retentionCutoff(berlinDate());
  await add(db, "old", "2025-01-10");
  await add(db, "recent", shift(-10));
  const status = await (await call(GET, "GET")).json();
  assert.deepEqual(status, { cutoff, due: 1, anonymised: 0, dryRun: true });
  assert.equal((await db.prepare("SELECT customer_name FROM reservations WHERE id='old'").first()).customer_name, "Gast");

  const run = await (await call(POST, "POST")).json();
  assert.deepEqual(run, { cutoff, due: 1, anonymised: 1, dryRun: false });
  const old = await db.prepare("SELECT customer_name,customer_phone,customer_email,notes FROM reservations WHERE id='old'").first();
  assert.deepEqual(old, { customer_name: "Anonymisiert", customer_phone: "", customer_email: "", notes: "" });
  assert.equal((await db.prepare("SELECT customer_name FROM reservations WHERE id='recent'").first()).customer_name, "Gast");
  assert.equal((await (await call(GET, "GET")).json()).due, 0);
});

test("reminder text: hidden at 0, singular and plural, German date", () => {
  assert.equal(retentionReminderText({ cutoff: "2026-08-30", due: 0, anonymised: 0, dryRun: true }), null);
  const one = retentionReminderText({ cutoff: "2026-08-30", due: 1, anonymised: 0, dryRun: true });
  assert.equal(one.title, "1 Reservierung ist älter als 3 Monate");
  assert.match(one.detail, /vor dem 30\.08\.2026/);
  assert.match(one.confirm, /^Bei 1 Reservierung vor dem 30\.08\.2026/);
  const many = retentionReminderText({ cutoff: "2027-02-05", due: 12, anonymised: 0, dryRun: true });
  assert.equal(many.title, "12 Reservierungen sind älter als 3 Monate");
  assert.match(many.confirm, /^Bei 12 Reservierungen vor dem 05\.02\.2027/);
});
