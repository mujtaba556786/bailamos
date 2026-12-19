// Admin "Datum/Uhrzeit ändern": login, validation, saving, history, table warning, guest mail.
// Mail is recorded, never sent; the database is an in-memory test database. Run: npm run test:reschedule
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { env } from "cloudflare:workers";
import { defaultOperations, saveOperations } from "../lib/operations-config.ts";
import { addDays, berlinDate, serviceTimes, wallTimeToEpoch } from "../lib/booking-policy.ts";
import { createBooking } from "../lib/booking-service.ts";
import { parseReschedule, rescheduleBooking, rescheduleSummary, staffTimes } from "../lib/reschedule.ts";
import { rescheduledMessage } from "../lib/reservation-mail.ts";
import { GET as detail } from "../app/api/admin/reservations/route.ts";
import { GET, POST } from "../app/api/admin/reservations/reschedule/route.ts";
import { primeSessions, sessionHeaders } from "./helpers/admin-session.mjs";

const ADMIN = "test-admin-key-0123456789", STAFF = "test-staff-key-0123456789", URL_PATH = "/api/admin/reservations/reschedule";
const TODAY = berlinDate(), DAY = addDays(TODAY, 20), OTHER = addDays(TODAY, 25);
const german = (date) => date.split("-").reverse().join(".");
const instances = [];
after(() => Promise.all(instances.map((mf) => mf.dispose())));
beforeEach(() => { globalThis.__mails = []; globalThis.__mailFail = false; });

async function freshDb() {
  const mf = new Miniflare({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', d1Databases: ["DB"] });
  instances.push(mf);
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort())
    for (const statement of (await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8")).split("--> statement-breakpoint").filter((value) => value.trim())) await db.prepare(statement).run();
  env.DB = db; env.ADMIN_API_KEY = ADMIN; env.STAFF_ADMIN_KEY = STAFF;
  await primeSessions(db);
  return db;
}
let counter = 0;
async function add(db, { status = "confirmed", date = DAY, time = "16:00", guests = 2, table = "table-12", name = "Frau Test", email = "gast@example.com" } = {}) {
  const id = `R-${++counter}`, start = wallTimeToEpoch(date, time);
  await db.prepare("INSERT INTO reservations (id,short_code,status,date,time,guest_count,duration_minutes,table_id,customer_name,customer_phone,customer_email,starts_at,ends_at,created_at,updated_at) VALUES (?,?,?,?,?,?,120,?,?,'+491',?,?,?,'x','x')")
    .bind(id, `BLMS-${id}`, status, date, time, guests, table ?? `open-${id}`, name, email, start, start + 7200).run();
  return id;
}
const request = (method, query, body, key = ADMIN, headers = {}) => new Request(`http://test${URL_PATH}${query}`, { method, headers: { ...sessionHeaders(`http://test${URL_PATH}`, key), ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body && JSON.stringify(body) });
const post = async (body, key, headers) => { const response = await POST(request("POST", "", body, key, headers)); return { ...(await response.json()), http: response.status }; };
const options = async (params, key) => { const response = await GET(request("GET", `?${new URLSearchParams(params)}`, undefined, key)); return { ...(await response.json()), http: response.status }; };
const change = (id, extra = {}) => ({ id, version: 0, date: DAY, time: "13:00", guests: 2, tableId: null, ...extra });
const row = (db, id) => db.prepare("SELECT * FROM reservations WHERE id = ?").bind(id).first();
const events = async (db, id) => (await db.prepare("SELECT * FROM reservation_events WHERE reservation_id = ? ORDER BY rowid").bind(id).all()).results;

test("without a login session both methods answer 401 and nothing changes", async () => {
  const db = await freshDb(), id = await add(db);
  for (const key of [null, "wrong"]) {
    assert.equal((await post(change(id), key)).http, 401);
    assert.equal((await options({ id, date: DAY }, key)).http, 401);
  }
  assert.equal((await post(change(id), ADMIN, { origin: "https://evil.example" })).http, 403, "request from another website");
  assert.equal((await row(db, id)).time, "16:00");
  assert.deepEqual(await events(db, id), []);
});

test("staff may change a booking only with the reservations tab", async () => {
  const db = await freshDb(), id = await add(db), config = structuredClone(defaultOperations);
  config.booking.staffTabs = ["menu"];
  await saveOperations(db, config, 0);
  assert.equal((await post(change(id), STAFF)).http, 403);
  assert.equal((await row(db, id)).time, "16:00");
  config.booking.staffTabs = ["reservations"];
  await saveOperations(db, config, 1);
  assert.equal((await post(change(id), STAFF)).http, 200);
});

test("moves the booking to 13:00 without a table and writes the history entry", async () => {
  const db = await freshDb(), id = await add(db);
  const result = await post(change(id));
  assert.equal(result.status, "confirmed");
  const saved = await row(db, id);
  assert.deepEqual([saved.date, saved.time, saved.guest_count, saved.table_id, saved.version, saved.status], [DAY, "13:00", 2, `open-${id}`, 1, "confirmed"]);
  assert.deepEqual([saved.starts_at, saved.ends_at], [wallTimeToEpoch(DAY, "13:00"), wallTimeToEpoch(DAY, "15:00")]);
  const [event, ...more] = await events(db, id);
  assert.equal(more.length, 0);
  assert.equal(event.reason, `Umgebucht: ${german(DAY)} 16:00 → 13:00, Tisch 12 → Ohne Tisch`);
  assert.deepEqual([event.actor, event.previous_status, event.status, event.version], ["owner", "confirmed", "confirmed", 1]);
  assert.ok(Math.abs(Date.parse(event.created_at) - Date.now()) < 60000);
  // The existing detail view shows the new slot and the entry.
  const view = await (await detail(new Request(`http://test/api/admin/reservations?id=${id}`, { headers: sessionHeaders("http://test/", ADMIN) }))).json();
  assert.deepEqual([view.reservation.time, view.reservation.table_name, view.events[0].reason], ["13:00", "Ohne Tisch", event.reason]);
});

test("history texts for every kind of change", () => {
  const base = { date: "2026-12-20", time: "16:00", guests: 2, table: "Tisch 12" };
  assert.equal(rescheduleSummary(base, { ...base, time: "13:00" }), "Umgebucht: 20.12.2026 16:00 → 13:00");
  assert.equal(rescheduleSummary(base, { ...base, date: "2026-12-21", time: "13:00", guests: 3 }), "Umgebucht: 20.12.2026 16:00 → 21.12.2026 13:00, Gäste 2 → 3");
  assert.equal(rescheduleSummary(base, { ...base, table: "Ohne Tisch" }), "Geändert: Tisch 12 → Ohne Tisch");
});

test("invalid input is refused and changes nothing", async () => {
  const db = await freshDb(), id = await add(db);
  const cases = [
    [{ date: "20.12.2026" }, "INVALID_DATE"], [{ date: "2027-02-30" }, "INVALID_DATE"], [{ date: addDays(TODAY, 400) }, "INVALID_DATE"], [{ date: undefined }, "INVALID_DATE"],
    [{ date: addDays(TODAY, -1) }, "PAST_DATE"],
    [{ time: "25:00" }, "INVALID_TIME"], [{ time: 13 }, "INVALID_TIME"], [{ time: "13:00'; DROP TABLE reservations;--" }, "INVALID_TIME"],
    [{ time: "11:30" }, "OUTSIDE_SERVICE"], [{ time: "22:00" }, "OUTSIDE_SERVICE"], [{ time: "13:10" }, "OUTSIDE_SERVICE"],
    [{ guests: 0 }, "INVALID_GUESTS"], [{ guests: 25 }, "INVALID_GUESTS"], [{ guests: 2.5 }, "INVALID_GUESTS"], [{ guests: "2" }, "INVALID_GUESTS"],
    [{ tableId: "table-99" }, "INVALID_TABLE"], [{ tableId: undefined }, "INVALID_TABLE"], [{ tableId: "' OR 1=1" }, "INVALID_TABLE"],
    [{ version: -1 }, "INVALID_REQUEST"], [{ version: 5 }, "STALE_VERSION"], [{ notifyGuest: "yes" }, "INVALID_REQUEST"],
    [{ id: "R-unknown" }, "NOT_FOUND"], [{ id: 5 }, "INVALID_ID"],
    [{ time: "16:00", tableId: "table-12" }, "NO_CHANGES"],
  ];
  for (const [extra, code] of cases) {
    const result = await post(change(id, extra));
    assert.equal(result.code, code, JSON.stringify(extra));
    assert.ok(result.http >= 400 && result.http < 500);
  }
  assert.equal((await POST(request("POST", "", null, ADMIN))).status, 415, "only JSON");
  assert.deepEqual([(await row(db, id)).version, await events(db, id), globalThis.__mails], [0, [], []]);
});

test("1 and 24 guests are allowed", async () => {
  const db = await freshDb(), id = await add(db);
  assert.equal((await post(change(id, { guests: 24 }))).guests, 24);
  assert.equal((await post(change(id, { version: 1, guests: 1 }))).guests, 1);
});

test("a time today that has passed is refused; a closed weekday is refused", () => {
  const now = new Date("2027-01-15T14:00:00Z"); // 15:00 in Berlin, a Friday
  const input = { date: "2027-01-15", guests: 2, tableId: null };
  assert.throws(() => parseReschedule({ ...input, time: "15:00" }, defaultOperations, "", now), { code: "PAST_TIME" });
  assert.equal(parseReschedule({ ...input, time: "15:30" }, defaultOperations, "", now).time, "15:30");
  const closed = structuredClone(defaultOperations); closed.restaurant.openingHours.saturday = "closed";
  assert.throws(() => parseReschedule({ ...input, date: "2027-01-16", time: "15:00" }, closed, "", now), { code: "CLOSED" });
  assert.deepEqual(staffTimes("2027-01-16", closed, now), []);
});

test("start times: opening hours in the steps of the online form, every online time included", () => {
  const now = new Date("2027-01-14T08:00:00Z"), times = staffTimes("2027-01-15", defaultOperations, now);
  assert.deepEqual([times[0], times[1], times.at(-1)], ["12:00", "12:30", "21:30"]);
  for (const time of serviceTimes("2027-01-15", now, defaultOperations)) assert.ok(times.includes(time), time);
});

test("a taken table gives a warning with the other booking, and saving still works", async () => {
  const db = await freshDb(), id = await add(db), other = await add(db, { time: "13:00", guests: 7, name: "Yvonne Beispiel" });
  await add(db, { time: "13:00", status: "cancelled", name: "Storniert" });
  const expected = [{ id: other, code: `BLMS-${other}`, name: "Yvonne Beispiel", time: "13:00", guests: 7 }];
  assert.deepEqual((await options({ id, date: DAY, time: "13:00", table: "table-12" })).conflicts, expected);
  assert.deepEqual((await options({ id, date: DAY, time: "14:30", table: "table-12" })).conflicts, expected, "overlapping table time");
  for (const free of [{ time: "15:00", table: "table-12" }, { time: "13:00", table: "table-08" }, { time: "13:00", table: "" }]) assert.deepEqual((await options({ id, date: DAY, ...free })).conflicts, [], JSON.stringify(free));
  const saved = await post(change(id, { tableId: "table-12" }));
  assert.deepEqual([saved.ok, saved.conflicts], [true, expected]);
  assert.equal((await row(db, id)).table_id, "table-12");
  assert.equal((await row(db, other)).version, 0, "the other booking is untouched");
});

test("days and times closed for online booking only show a note", async () => {
  const db = await freshDb(), id = await add(db), config = structuredClone(defaultOperations);
  config.restaurant.reservation.blockedDates = [OTHER];
  await saveOperations(db, config, 0);
  assert.match((await options({ id, date: OTHER, time: "13:00" })).notice, /gesperrt/);
  assert.equal((await options({ id, date: DAY, time: "13:00" })).notice, "");
});

test("only open and confirmed bookings can be changed", async () => {
  const db = await freshDb();
  for (const status of ["cancelled", "completed", "declined", "no_show", "arrived", "seated"]) {
    const id = await add(db, { status });
    assert.equal((await post(change(id, { notifyGuest: true }))).code, "NOT_RESCHEDULABLE", status);
    assert.equal((await options({ id, date: DAY })).code, "NOT_RESCHEDULABLE", status);
    assert.equal((await row(db, id)).time, "16:00");
  }
  assert.equal(globalThis.__mails.length, 0);
  const id = await add(db, { status: "pending" });
  assert.equal((await post(change(id))).ok, true);
  assert.equal((await row(db, id)).status, "pending", "moving does not confirm the request");
});

test("the guest gets a mail only when the checkbox is on", async () => {
  const db = await freshDb(), id = await add(db);
  assert.equal((await post(change(id))).mail, undefined);
  assert.equal((await post(change(id, { version: 1, time: "13:30", notifyGuest: false }))).mail, undefined);
  assert.equal(globalThis.__mails.length, 0);
  assert.deepEqual((await post(change(id, { version: 2, date: OTHER, time: "14:00", guests: 3, notifyGuest: true }))).mail, { sent: true });
  assert.equal(globalThis.__mails.length, 1);
  const [mail] = globalThis.__mails;
  assert.equal(mail.to, "gast@example.com");
  for (const part of [`BLMS-${id}`, german(OTHER), "14:00 Uhr", "Personen: 3 (bisher 2)", `Datum: ${german(OTHER)} (bisher ${german(DAY)})`, "Uhrzeit: 14:00 Uhr (bisher 13:30 Uhr)", "Geändert: Datum, Uhrzeit und Personen.", "Telefonisch erreichen Sie uns unter 03381 2181443."]) assert.ok(mail.text.includes(part), part);
  assert.ok(mail.html.includes("Telefonisch erreichen Sie uns unter 03381 2181443.") && !/Tisch|English/.test(mail.text));
  assert.equal((await events(db, id)).at(-1).reason, "Änderungs-E-Mail gesendet");
});

test("the mail names the changed table, and only what really changed", async () => {
  const db = await freshDb(), id = await add(db), send = (version, extra) => post(change(id, { version, notifyGuest: true, ...extra }));
  await send(0, { time: "16:00", tableId: "table-08" });
  await send(1, { time: "13:00", tableId: null });
  await send(2, { time: "13:30", tableId: null });
  const [table, both, timeOnly] = globalThis.__mails.map((mail) => mail.text);
  assert.ok(table.includes("Geändert: Tisch. ") && table.includes("Tisch: Tisch 08") && !table.includes("bisher"));
  assert.ok(both.includes("Geändert: Uhrzeit und Tisch. ") && both.includes("Uhrzeit: 13:00 Uhr (bisher 16:00 Uhr)") && both.includes("Tisch: Wir wählen vor Ort einen passenden Tisch für Sie aus."));
  assert.ok(timeOnly.includes("Geändert: Uhrzeit. ") && !timeOnly.includes("Tisch"));
});

test("a failed mail keeps the change and is reported; no address means no mail", async () => {
  const db = await freshDb(), id = await add(db), erased = await add(db, { email: "", table: null });
  globalThis.__mailFail = true;
  const result = await post(change(id, { notifyGuest: true }));
  assert.deepEqual([result.ok, result.mail.sent, (await row(db, id)).time], [true, false, "13:00"]);
  assert.match((await events(db, id)).at(-1).reason, /^Änderungs-E-Mail fehlgeschlagen/);
  globalThis.__mailFail = false;
  assert.equal((await post(change(erased, { notifyGuest: true }))).mail.sent, false);
  assert.equal(globalThis.__mails.length, 0);
});

test("the mail escapes the name, and an open request is not described as confirmed", () => {
  const details = { id: "R-1", reference: "BLMS-ABC234", name: "<b>Eva</b>", email: "e@example.com", date: "2026-12-20", time: "13:00", guests: 2 };
  assert.ok(rescheduledMessage(details).html.includes("&lt;b&gt;Eva") && !rescheduledMessage(details).html.includes("<b>Eva"));
  assert.match(rescheduledMessage(details, true).text, /noch nicht verbindlich/);
  assert.doesNotMatch(rescheduledMessage(details).text, /verbindlich/);
});

test("two changes at the same moment: one wins, one history entry", async () => {
  const db = await freshDb(), id = await add(db);
  const results = await Promise.all(["13:00", "14:00"].map((time) => post(change(id, { time }))));
  assert.deepEqual(results.map((result) => result.code ?? "ok").sort(), ["STALE_VERSION", "ok"]);
  const entries = await events(db, id);
  assert.equal(entries.length, 1);
  assert.ok(entries[0].reason.includes(`→ ${(await row(db, id)).time}`));
});

test("a moved online booking frees its old time for the guest; a real duplicate is refused", async () => {
  const db = await freshDb();
  const body = (time) => ({ date: DAY, time, guestCount: 2, tableId: "restaurant-choice", customer: { name: "Online Gast", phone: "+491700000001", email: "online@example.com" }, occasion: "", dietary: "", notes: "", marketingConsent: false });
  const book = (time) => createBooking(db, body(time), crypto.randomUUID(), new Date(), defaultOperations);
  const first = (await book("16:00")).reservation.id;
  await rescheduleBooking(db, change(first), defaultOperations);
  const second = (await book("16:00")).reservation.id;
  assert.notEqual(second, first);
  await assert.rejects(rescheduleBooking(db, change(second), defaultOperations), { code: "DUPLICATE_BOOKING" });
  assert.equal((await row(db, second)).time, "16:00");
  assert.equal((await events(db, second)).length, 1, "no history entry for the refused change");
});
