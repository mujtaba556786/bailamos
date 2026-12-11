// Temporary online reservation blocking (date + time range). Pure rules with a fixed clock, then a real D1
// (Miniflare, in memory, all migrations) through the public booking route and the admin route.
// Run: npm run test:blocked-periods
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { env } from "cloudflare:workers";
import { parsePeriod, normalisePeriods, isTimeBlocked, upcomingPeriods, addPeriod, removePeriod, isActiveNow, periodId, mergedRanges, BLOCKED_PERIOD_MESSAGE, BlockedPeriodError, MAX_BLOCKED_PERIODS } from "../lib/blocked-periods.ts";
import { slot, serviceTimes, berlinDate, addDays } from "../lib/booking-policy.ts";
import { createBooking } from "../lib/booking-service.ts";
import { defaultOperations, validateOperations, saveOperations, getOperations } from "../lib/operations-config.ts";
import * as admin from "../app/api/admin/blocked-periods/route.ts";
import * as publicRoute from "../app/api/reservations/route.ts";
import { setSiteLock } from "../lib/marketing-content.ts";
import { primeSessions, sessionHeaders } from "./helpers/admin-session.mjs";

const ADMIN = "test-admin-key-0123456789", STAFF = "test-staff-key-0123456789";
const instances = [];
after(() => Promise.all(instances.map((mf) => mf.dispose())));
async function freshDb() {
  const mf = new Miniflare({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', d1Databases: ["DB"] });
  instances.push(mf);
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir(new URL("../drizzle/", import.meta.url))).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    for (const statement of sql.split("--> statement-breakpoint").filter((v) => v.trim())) await db.prepare(statement).run();
  }
  env.DB = db; env.ADMIN_API_KEY = ADMIN; env.STAFF_ADMIN_KEY = STAFF;
  await primeSessions(db);
  await setSiteLock(db, false); // like the live site: opened, online booking released
  return db;
}
const withBlocks = (blockedPeriods) => ({ ...defaultOperations, booking: { ...defaultOperations.booking, blockedPeriods } });
const P = (date, start, end) => parsePeriod({ date, start, end });
// Fixed clock: Fri 11 Dec 2026, 10:00 in Berlin (09:00 UTC, winter time).
const NOW = new Date("2026-12-11T09:00:00Z"), DAY = "2026-12-11";
const guest = (date, time, email = `g${Math.random().toString(36).slice(2)}@example.test`) => ({ date, time, guestCount: 2, customer: { name: "Test Gast", phone: "+49123456789", email } });

// ---------- Pure rules ----------
test("parsePeriod validates date, times and order", () => {
  assert.deepEqual(P(DAY, "17:00", "19:00"), { id: "2026-12-11_1700-1900", date: DAY, start: "17:00", end: "19:00" });
  for (const bad of [{ date: "2026-02-30", start: "17:00", end: "19:00" }, { date: DAY, start: "7:00", end: "19:00" }, { date: DAY, start: "17:00", end: "24:00" }, { date: DAY, start: "19:00", end: "19:00" }, { date: DAY, start: "19:00", end: "17:00" }, null]) {
    assert.throws(() => parsePeriod(bad), BlockedPeriodError);
  }
});

test("block 17:00–19:00: 17:00–18:30 blocked, 16:30 and 19:00 open (end is exclusive)", () => {
  const blocks = [P(DAY, "17:00", "19:00")];
  for (const t of ["17:00", "17:30", "18:00", "18:59"]) assert.equal(isTimeBlocked(blocks, DAY, t), true, t);
  for (const t of ["12:00", "16:30", "16:59", "19:00", "20:00"]) assert.equal(isTimeBlocked(blocks, DAY, t), false, t);
  assert.equal(isTimeBlocked(blocks, "2026-12-12", "17:00"), false, "other days unaffected");
  assert.equal(isTimeBlocked([], DAY, "17:00"), false);
  assert.equal(isTimeBlocked(undefined, DAY, "17:00"), false);
  assert.equal(isTimeBlocked(blocks, DAY, "bad"), false);
});

test("overlapping or touching blocks on one day merge into ONE entry; separate ones stay separate", () => {
  let blocks = addPeriod([], { date: DAY, start: "17:00", end: "19:00" }, DAY, "10:00").periods;
  const second = addPeriod(blocks, { date: DAY, start: "18:00", end: "21:30" }, DAY, "10:00");
  assert.equal(second.merged, true);
  assert.deepEqual(second.periods, [P(DAY, "17:00", "21:30")], "one entry, not two");
  assert.deepEqual(second.added, P(DAY, "17:00", "21:30"));
  blocks = second.periods;
  for (const t of ["17:00", "18:30", "19:00", "21:00"]) assert.equal(isTimeBlocked(blocks, DAY, t), true, t);
  assert.equal(isTimeBlocked(blocks, DAY, "21:30"), false);
  // Touching (ends where the other starts) merges too; a gap keeps two entries; other days are separate.
  assert.deepEqual(addPeriod(blocks, { date: DAY, start: "21:30", end: "22:00" }, DAY, "10:00").periods, [P(DAY, "17:00", "22:00")]);
  const gap = addPeriod(blocks, { date: DAY, start: "12:00", end: "13:00" }, DAY, "10:00");
  assert.equal(gap.merged, false);
  assert.equal(gap.periods.length, 2);
  assert.equal(addPeriod(blocks, { date: "2026-12-12", start: "17:00", end: "19:00" }, DAY, "10:00").periods.length, 2);
  // A block already inside an existing one is refused with the existing range named.
  assert.throws(() => addPeriod(blocks, { date: DAY, start: "18:00", end: "19:00" }, DAY, "10:00"), /bereits gesperrt \(17:00–21:30 Uhr\)/);
  // Reopening the merged entry opens the whole range.
  assert.equal(isTimeBlocked(removePeriod(blocks, periodId(DAY, "17:00", "21:30")), DAY, "18:00"), false);
});

test("addPeriod refuses duplicates and past periods, prunes old days; removePeriod refuses unknown ids", () => {
  const old = P("2026-12-01", "12:00", "13:00");
  const { periods, added } = addPeriod([old], { date: DAY, start: "17:00", end: "19:00" }, DAY, "10:00");
  assert.deepEqual(periods, [added], "past day cleaned out");
  assert.throws(() => addPeriod(periods, { date: DAY, start: "17:00", end: "19:00" }, DAY, "10:00"), /bereits gesperrt/);
  assert.throws(() => addPeriod([], { date: "2026-12-10", start: "17:00", end: "19:00" }, DAY, "10:00"), /Vergangenheit/);
  assert.throws(() => addPeriod([], { date: DAY, start: "08:00", end: "10:00" }, DAY, "10:00"), /Vergangenheit/);
  assert.equal(addPeriod([], { date: DAY, start: "08:00", end: "10:30" }, DAY, "10:00").periods.length, 1, "running block may still be added");
  assert.throws(() => removePeriod(periods, "nope"), /nicht \(mehr\) gesperrt/);
  const many = Array.from({ length: MAX_BLOCKED_PERIODS }, (_, i) => P(addDays(DAY, 1 + i), "12:00", "13:00"));
  assert.throws(() => addPeriod(many, { date: DAY, start: "17:00", end: "19:00" }, DAY, "10:00"), /Zu viele/);
});

test("upcomingPeriods shows running and future blocks, sorted; isActiveNow marks the running one", () => {
  const blocks = [P("2026-12-20", "12:00", "14:00"), P(DAY, "17:00", "19:00"), P(DAY, "08:00", "09:30"), P("2026-12-01", "17:00", "19:00")];
  assert.deepEqual(upcomingPeriods(blocks, DAY, "10:00").map((p) => p.id), ["2026-12-11_1700-1900", "2026-12-20_1200-1400"]);
  assert.equal(isActiveNow(blocks[1], DAY, "17:30"), true);
  assert.equal(isActiveNow(blocks[1], DAY, "19:00"), false);
  assert.equal(isActiveNow(blocks[0], DAY, "13:00"), false);
});

test("normalisePeriods: absent → none, bad entries dropped (never breaks the whole settings), duplicates merged", () => {
  assert.deepEqual(normalisePeriods(undefined), []);
  assert.deepEqual(normalisePeriods("x"), []);
  const kept = normalisePeriods([{ date: DAY, start: "18:00", end: "19:00" }, { date: DAY, start: "17:00", end: "19:00" }, { date: DAY, start: "17:00", end: "19:00" }, { date: "bad", start: "1", end: "2" }]);
  assert.deepEqual(kept.map((p) => p.id), ["2026-12-11_1700-1900"], "stored overlaps are merged too");
  assert.deepEqual(normalisePeriods([{ date: DAY, start: "17:00", end: "19:00" }, { date: DAY, start: "17:00", end: "21:30" }]), [P(DAY, "17:00", "21:30")]);
  const config = validateOperations({ ...structuredClone(defaultOperations), booking: { ...defaultOperations.booking, blockedPeriods: [{ date: DAY, start: "17:00", end: "19:00" }, { evil: "<script>" }] } });
  assert.deepEqual(config.booking.blockedPeriods, [P(DAY, "17:00", "19:00")]);
  assert.deepEqual(validateOperations(structuredClone({ ...defaultOperations, booking: { leadMinutes: 30, horizonDays: 180 } })).booking.blockedPeriods, []);
});

test("mergedRanges joins overlapping and touching blocks of one day only", () => {
  const blocks = [P(DAY, "18:00", "20:30"), P(DAY, "17:00", "19:00"), P(DAY, "21:00", "21:30"), P(DAY, "20:30", "21:00"), P(DAY, "12:00", "13:00"), P("2026-12-12", "15:00", "16:00")];
  assert.deepEqual(mergedRanges(blocks, DAY), [{ start: "12:00", end: "13:00" }, { start: "17:00", end: "21:30" }]);
  assert.deepEqual(mergedRanges([P(DAY, "17:00", "19:00"), P(DAY, "17:30", "18:00")], DAY), [{ start: "17:00", end: "19:00" }]);
  assert.deepEqual(mergedRanges(undefined, DAY), []);
});

// ---------- Booking policy (what guests can see and send) ----------
test("available times skip the blocked range only; slot() refuses it with the guest message", () => {
  const config = withBlocks([P(DAY, "17:00", "19:00")]);
  const open = serviceTimes(DAY, NOW, defaultOperations), times = serviceTimes(DAY, NOW, config);
  assert.ok(open.includes("17:00") && open.includes("16:30") && open.includes("19:00"));
  assert.deepEqual(open.filter((t) => !times.includes(t)), ["17:00", "17:30", "18:00", "18:30"]);
  assert.throws(() => slot(DAY, "17:30", NOW, config), (e) => e.code === "BLOCKED_PERIOD" && e.status === 422 && e.message === BLOCKED_PERIOD_MESSAGE);
  assert.equal(slot(DAY, "16:30", NOW, config).time, "16:30");
  assert.equal(slot(DAY, "19:00", NOW, config).time, "19:00");
  assert.doesNotMatch(BLOCKED_PERIOD_MESSAGE, /grund|reason|event|feier/i, "no internal reason revealed");
});

test("Berlin time zone: the block is on Berlin's day even when UTC is still the day before", () => {
  // 23:30 UTC on 11 Dec = 00:30 on 12 Dec in Berlin.
  const lateUtc = new Date("2026-12-11T23:30:00Z");
  assert.equal(berlinDate(lateUtc), "2026-12-12");
  const config = withBlocks([P("2026-12-12", "17:00", "19:00")]);
  assert.ok(!serviceTimes("2026-12-12", lateUtc, config).includes("17:00"));
  assert.ok(serviceTimes("2026-12-11", new Date("2026-12-11T05:00:00Z"), config).includes("17:00"));
  // Summer time (UTC+2) behaves the same, the block is wall-clock time.
  const summer = withBlocks([P("2027-07-02", "17:00", "19:00")]);
  assert.throws(() => slot("2027-07-02", "17:00", new Date("2027-06-01T10:00:00Z"), summer), { code: "BLOCKED_PERIOD" });
});

test("createBooking: blocked times rejected, before/after succeed, future-date block, existing bookings untouched", async () => {
  const db = await freshDb();
  // An existing confirmed reservation inside the time range that will be blocked.
  const existing = await createBooking(db, guest(DAY, "17:30"), crypto.randomUUID(), NOW, defaultOperations);
  await db.prepare("UPDATE reservations SET status='confirmed' WHERE id=?").bind(existing.reservation.id).run();
  const before = await db.prepare("SELECT * FROM reservations WHERE id=?").bind(existing.reservation.id).first();
  const config = withBlocks([P(DAY, "17:00", "19:00"), P("2026-12-24", "12:00", "22:00")]);
  await assert.rejects(createBooking(db, guest(DAY, "17:00"), crypto.randomUUID(), NOW, config), { code: "BLOCKED_PERIOD" });
  await assert.rejects(createBooking(db, guest(DAY, "18:30"), crypto.randomUUID(), NOW, config), { code: "BLOCKED_PERIOD" });
  assert.equal((await createBooking(db, guest(DAY, "16:30"), crypto.randomUUID(), NOW, config)).ok, true);
  assert.equal((await createBooking(db, guest(DAY, "19:00"), crypto.randomUUID(), NOW, config)).ok, true);
  await assert.rejects(createBooking(db, guest("2026-12-24", "14:00"), crypto.randomUUID(), NOW, config), { code: "BLOCKED_PERIOD" });
  assert.equal((await createBooking(db, guest("2026-12-23", "14:00"), crypto.randomUUID(), NOW, config)).ok, true);
  // A retry of an already-saved booking (same Idempotency-Key) is a replay, not a new booking: still answered.
  const key = crypto.randomUUID(), body = guest("2026-12-24", "18:00");
  const first = await createBooking(db, body, key, NOW, defaultOperations);
  assert.equal((await createBooking(db, body, key, NOW, config)).reservation.id, first.reservation.id);
  const afterRow = await db.prepare("SELECT * FROM reservations WHERE id=?").bind(existing.reservation.id).first();
  assert.deepEqual(afterRow, before, "existing confirmed reservation is byte-for-byte unchanged");
  const blockedRows = await db.prepare("SELECT COUNT(*) AS n FROM reservations WHERE date=? AND time IN ('17:00','18:30')").bind(DAY).first();
  assert.equal(blockedRows.n, 0, "no reservation was stored for a blocked time");
});

test("saving settings without the field (older open settings page) keeps stored blocks", async () => {
  const db = await freshDb();
  const one = await saveOperations(db, withBlocks([P("2026-12-24", "17:00", "19:00")]), 0);
  const legacy = structuredClone(one.config); delete legacy.booking.blockedPeriods;
  const two = await saveOperations(db, legacy, one.version);
  assert.deepEqual(two.config.booking.blockedPeriods, [P("2026-12-24", "17:00", "19:00")]);
  const three = await saveOperations(db, { ...two.config, booking: { ...two.config.booking, blockedPeriods: [] } }, two.version);
  assert.deepEqual(three.config.booking.blockedPeriods, [], "an explicit empty list does clear them");
});

// ---------- Admin route + public route against a real database ----------
const TOMORROW = addDays(berlinDate(), 1), LATER = addDays(berlinDate(), 5);
const adminCall = (method, body, key = ADMIN, extraHeaders = {}) => {
  const url = "http://test/api/admin/blocked-periods";
  return admin[method](new Request(url, { method, headers: { ...sessionHeaders(url, key), ...(body ? { "content-type": "application/json" } : {}), ...extraHeaders }, body: body ? JSON.stringify(body) : undefined }));
};
const times = async (date) => (await (await publicRoute.GET(new Request(`http://test/api/reservations?date=${date}&guests=2`))).json());
const book = (date, time) => publicRoute.POST(new Request("http://test/api/reservations", { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": crypto.randomUUID(), "cf-connecting-ip": `10.0.0.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(guest(date, time)) }));

test("admin route: login required, CSRF origin enforced, staff with reservations tab allowed, bad input refused", async () => {
  await freshDb();
  assert.equal((await adminCall("GET", undefined, "wrong")).status, 401);
  assert.equal((await admin.POST(new Request("http://test/api/admin/blocked-periods", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }))).status, 401);
  const crossSite = await adminCall("POST", { date: TOMORROW, start: "17:00", end: "19:00" }, ADMIN, { origin: "https://evil.example" });
  assert.equal(crossSite.status, 403);
  const staff = await adminCall("POST", { date: TOMORROW, start: "17:00", end: "19:00" }, STAFF);
  assert.equal(staff.status, 200);
  const bad = await adminCall("POST", { date: TOMORROW, start: "19:00", end: "17:00" });
  assert.equal(bad.status, 422);
  assert.match((await bad.json()).error, /Endzeit/);
  assert.equal((await adminCall("POST", { date: TOMORROW, start: "17:00", end: "19:00" })).status, 422, "duplicate refused");
  assert.equal((await adminCall("DELETE", { id: "x".repeat(41) })).status, 400);
  assert.equal((await adminCall("DELETE", { id: "2099-01-01_1700-1900" })).status, 422);
});

test("end to end: block → times hidden and direct POST refused → reopen → times and booking work again", async () => {
  const db = await freshDb();
  const openTimes = (await times(TOMORROW)).times;
  assert.ok(openTimes.includes("17:00") && openTimes.includes("19:00"));
  assert.equal((await times(TOMORROW)).periodBlocked, false);

  const added = await (await adminCall("POST", { date: TOMORROW, start: "17:00", end: "19:00" })).json();
  assert.deepEqual(added.added, { period: P(TOMORROW, "17:00", "19:00"), merged: false });
  assert.deepEqual(added.periods.map((p) => p.id), [periodId(TOMORROW, "17:00", "19:00")]);
  assert.equal((await getOperations(db)).config.booking.blockedPeriods.length, 1, "stored in the database");

  const blocked = await times(TOMORROW);
  assert.deepEqual(openTimes.filter((t) => !blocked.times.includes(t)), ["17:00", "17:30", "18:00", "18:30"]);
  assert.equal(blocked.periodBlocked, true);
  assert.deepEqual(blocked.blockedSlots, ["17:00", "17:30", "18:00", "18:30"], "blocked times listed separately for the message");
  assert.deepEqual(blocked.blockedRanges, [{ start: "17:00", end: "19:00" }]);
  assert.ok(!JSON.stringify(blocked).match(/reason|grund/i) || blocked.blockedReason === "", "no internal reason");
  assert.equal((await times(LATER)).periodBlocked, false, "other days unaffected");

  const direct = await book(TOMORROW, "17:30");
  assert.equal(direct.status, 422);
  assert.deepEqual(await direct.json(), { error: BLOCKED_PERIOD_MESSAGE, code: "BLOCKED_PERIOD" });
  const tableCheck = await publicRoute.GET(new Request(`http://test/api/reservations?date=${TOMORROW}&time=18:00&guests=2`));
  assert.equal(tableCheck.status, 422, "the time-check endpoint refuses too");
  assert.equal((await book(TOMORROW, "16:30")).status, 200);
  assert.equal((await book(TOMORROW, "19:00")).status, 200);

  const id = periodId(TOMORROW, "17:00", "19:00");
  const removed = await (await adminCall("DELETE", { id })).json();
  assert.deepEqual(removed.periods, []);
  assert.deepEqual((await times(TOMORROW)).times, openTimes, "availability returns immediately");
  assert.equal((await book(TOMORROW, "17:30")).status, 200);
});

test("admin route: overlapping and future blocks listed; concurrent adds both survive", async () => {
  await freshDb();
  await Promise.all([
    adminCall("POST", { date: LATER, start: "17:00", end: "19:00" }),
    adminCall("POST", { date: LATER, start: "18:00", end: "20:00" }),
    adminCall("POST", { date: TOMORROW, start: "12:00", end: "13:00" }),
  ]);
  const list = await (await adminCall("GET")).json();
  assert.deepEqual(list.periods.map((p) => p.id), [periodId(TOMORROW, "12:00", "13:00"), periodId(LATER, "17:00", "20:00")], "overlap shown as one entry");
  assert.equal(list.today, berlinDate());
  const later = (await times(LATER)).times;
  for (const t of ["17:00", "18:30", "19:30"]) assert.ok(!later.includes(t), t);
  assert.ok(later.includes("16:30") && later.includes("20:00"));
  assert.deepEqual((await times(LATER)).blockedRanges, [{ start: "17:00", end: "20:00" }], "overlap shown as one range");
});
