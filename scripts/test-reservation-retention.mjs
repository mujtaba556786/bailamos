// Reservation retention: personal data older than 3 months is cleared, newer rows are untouched.
// Runs the real SQL against an in-memory SQLite database behind a small D1-shaped adapter.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ANONYMISED_NAME, anonymiseExpiredReservations, retentionCutoff } from "../lib/reservation-retention.ts";

function d1(sqlite) {
  const prepare = (sql) => {
    const statement = { sql, params: [] };
    statement.bind = (...params) => ({ ...statement, params });
    statement.first = async function () { return sqlite.prepare(this.sql).get(...this.params) ?? null; };
    statement.run = async function () { const r = sqlite.prepare(this.sql).run(...this.params); return { meta: { changes: Number(r.changes) } }; };
    return statement;
  };
  return {
    prepare,
    batch: async (statements) => {
      sqlite.exec("BEGIN");
      try { const out = []; for (const s of statements) out.push(await s.run()); sqlite.exec("COMMIT"); return out; }
      catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
  };
}

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE reservations (id TEXT PRIMARY KEY, short_code TEXT, status TEXT, date TEXT, time TEXT, guest_count INTEGER,
    customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL, customer_email TEXT NOT NULL, occasion TEXT NOT NULL DEFAULT '',
    dietary TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', cancel_token TEXT NOT NULL DEFAULT '', change_reason TEXT NOT NULL DEFAULT '',
    booking_key_hash TEXT, booking_payload_hash TEXT, duplicate_fingerprint TEXT, updated_at TEXT);
    CREATE TABLE reservation_events (id TEXT PRIMARY KEY, reservation_id TEXT, status TEXT, reason TEXT NOT NULL DEFAULT '');`);
  const add = (id, date) => {
    sqlite.prepare(`INSERT INTO reservations VALUES (?,?,'confirmed',?,'18:00',4,'Max Muster','+49 170 1','max@example.com','Geburtstag','vegan','Fenster','sha256:x','Gast krank','k','p','f','2026-01-01')`).run(id, `C-${id}`, date);
    sqlite.prepare(`INSERT INTO reservation_events VALUES (?,?,'cancelled','Gast hat angerufen')`).run(`${id}:1`, id);
  };
  return { sqlite, db: d1(sqlite), add };
}

const NOW = new Date("2026-11-30T10:00:00Z"); // Berlin date 2026-11-30, cutoff 2026-08-30

test("cutoff is 3 calendar months back and clamps short months", () => {
  assert.equal(retentionCutoff("2026-11-30"), "2026-08-30");
  assert.equal(retentionCutoff("2026-05-31"), "2026-02-28");
  assert.equal(retentionCutoff("2028-05-31"), "2028-02-29");
  assert.equal(retentionCutoff("2027-02-15"), "2026-11-15");
  assert.equal(retentionCutoff("2026-03-10", 1), "2026-02-10");
});

test("clears personal data only on rows dated before the cutoff", async () => {
  const { sqlite, db, add } = setup();
  add("old", "2026-08-29");
  add("edge", "2026-08-30");
  add("future", "2026-12-24");
  const result = await anonymiseExpiredReservations(db, { now: NOW });
  assert.deepEqual(result, { cutoff: "2026-08-30", due: 1, anonymised: 1, dryRun: false });

  const old = sqlite.prepare("SELECT * FROM reservations WHERE id='old'").get();
  assert.equal(old.customer_name, ANONYMISED_NAME);
  for (const field of ["customer_phone", "customer_email", "occasion", "dietary", "notes", "cancel_token", "change_reason"]) assert.equal(old[field], "", field);
  for (const field of ["booking_key_hash", "booking_payload_hash", "duplicate_fingerprint"]) assert.equal(old[field], null, field);
  assert.equal(old.updated_at, NOW.toISOString());
  // Statistics stay.
  assert.deepEqual([old.date, old.time, old.guest_count, old.status, old.short_code], ["2026-08-29", "18:00", 4, "confirmed", "C-old"]);
  assert.equal(sqlite.prepare("SELECT reason FROM reservation_events WHERE reservation_id='old'").get().reason, "");

  for (const id of ["edge", "future"]) {
    assert.equal(sqlite.prepare("SELECT customer_name FROM reservations WHERE id=?").get(id).customer_name, "Max Muster");
    assert.equal(sqlite.prepare("SELECT reason FROM reservation_events WHERE reservation_id=?").get(id).reason, "Gast hat angerufen");
  }
});

test("dry run counts without changing anything", async () => {
  const { sqlite, db, add } = setup();
  add("a", "2026-01-01");
  add("b", "2026-02-01");
  const result = await anonymiseExpiredReservations(db, { now: NOW, dryRun: true });
  assert.deepEqual(result, { cutoff: "2026-08-30", due: 2, anonymised: 0, dryRun: true });
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM reservations WHERE customer_name='Max Muster'").get().n, 2);
});

test("second run finds nothing left and does not touch rows again", async () => {
  const { sqlite, db, add } = setup();
  add("a", "2026-01-01");
  await anonymiseExpiredReservations(db, { now: NOW });
  const stamp = sqlite.prepare("SELECT updated_at FROM reservations").get().updated_at;
  const again = await anonymiseExpiredReservations(db, { now: new Date("2026-12-01T10:00:00Z") });
  assert.deepEqual(again, { cutoff: "2026-09-01", due: 0, anonymised: 0, dryRun: false });
  assert.equal(sqlite.prepare("SELECT updated_at FROM reservations").get().updated_at, stamp);
});

test("empty database and default clock work", async () => {
  const { db } = setup();
  const result = await anonymiseExpiredReservations(db);
  assert.equal(result.due, 0);
  assert.match(result.cutoff, /^\d{4}-\d{2}-\d{2}$/);
});
