// Feedback emails: consent saved with the booking, "Gäste mit Besuch", one review request per person, the daily
// 10:00 email, unsubscribe, switch and log. Mail is recorded, never sent; the database is in memory. Run: npm run test:feedback
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { env } from "cloudflare:workers";
import { createBooking } from "../lib/booking-service.ts";
import { addDays, berlinDate } from "../lib/booking-policy.ts";
import { failureText, feedbackLog, feedbackMessage, getAutoSend, runDailyFeedback, setAutoSend } from "../lib/feedback-mail.ts";
import { continueCampaign, startCampaign } from "../lib/newsletter-send.ts";
import { clearOldVisitRecipients, claimReviewRequest, parseVisitRange, visitedRecipients } from "../lib/review-requests.ts";
import { buildMessage } from "../lib/mail.ts";
import { SmtpError, providerError } from "../lib/mail-error.ts";
import { GET as sendState, POST as send } from "../app/api/admin/newsletter/send/route.ts";
import { GET as feedbackState, POST as feedbackSwitch } from "../app/api/admin/newsletter/feedback/route.ts";
import { GET as unsubscribe, POST as unsubscribePost } from "../app/api/feedback/unsubscribe/route.ts";
import { POST as newsletterUnsubscribe } from "../app/api/newsletter/unsubscribe/route.ts";
import { GET as bookings } from "../app/api/admin/reservations/route.ts";
import { POST as withdraw } from "../app/api/admin/reservations/feedback/route.ts";
import { primeSessions, sessionHeaders } from "./helpers/admin-session.mjs";

const ADMIN = "test-admin-key-0123456789", STAFF = "test-staff-key-0123456789";
const WINTER = new Date("2027-01-15T09:00:00Z"), YESTERDAY = "2027-01-14"; // 10:00 in Berlin
const RANGE = { from: "2027-01-01", to: YESTERDAY };
const REVIEW = "https://search.google.com/local/writereview?placeid=ChIJp3hMn8DHqEcRBqL-n8mRK4c";
const instances = [];
after(() => Promise.all(instances.map((mf) => mf.dispose())));
beforeEach(() => { globalThis.__mails = []; globalThis.__mailFail = false; globalThis.__mailFailWhen = null; delete env.NEWSLETTER_DRY_RUN; });

async function freshDb(auto = true) {
  const mf = new Miniflare({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', d1Databases: ["DB"] });
  instances.push(mf);
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    for (const statement of sql.split("--> statement-breakpoint").filter((value) => value.replace(/--.*$/gm, "").trim())) await db.prepare(statement).run();
  }
  env.DB = db; env.ADMIN_API_KEY = ADMIN; env.STAFF_ADMIN_KEY = STAFF;
  await primeSessions(db);
  if (auto) await setAutoSend(db, true);
  return db;
}
let counter = 0;
async function visit(db, email, { date = YESTERDAY, status = "confirmed", consent = true, locale = "de", name = "Ana Gast" } = {}) {
  const id = `R-${++counter}`;
  await db.prepare(`INSERT INTO reservations (id,short_code,status,date,time,guest_count,table_id,customer_name,customer_phone,customer_email,feedback_consent_at,locale,created_at,updated_at)
    VALUES (?,?,?,?,'18:00',2,?,?,'+491700000000',?,?,?,'2027-01-01T10:00:00Z','2027-01-01T10:00:00Z')`).bind(id, `BLMS-${counter}`, status, date, `open-${id}`, name, email, consent ? "2027-01-01T10:00:00Z" : null, locale).run();
  return id;
}
const subscriber = (db, email, status, token = null) => db.prepare(`INSERT INTO newsletter_subscribers (email,name,status,consent_source,consent_at,created_at,updated_at,unsubscribe_token)
  VALUES (?,'Gast',?,'website','x','x','x',?)`).bind(email, status, token).run();
const recipients = () => globalThis.__mails.map((mail) => mail.to).sort();
const run = (db, now = WINTER) => runDailyFeedback(db, env, now);
const linkIn = (mail) => /https:\/\/\S+unsubscribe\?token=[a-f0-9]{48}/.exec(mail.text)[0];
async function campaign(db, range = RANGE, now = WINTER, subject = "Wie war's?") {
  let state = await startCampaign(db, subject, "Wir freuen uns auf Ihre Meinung.", true, now, range);
  while (state.status === "sending") state = await continueCampaign(db, env, state.id, now);
  return state;
}
const req = (method, path, body, key = ADMIN) => new Request(`http://test${path}`, { method, headers: { ...sessionHeaders(`http://test${path}`, key), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

// 1. Consent
test("the booking stores the feedback consent with its time and the page language; without the tick nothing is stored", async () => {
  const db = await freshDb();
  const book = async (n, extra) => {
    const now = new Date();
    const result = await createBooking(db, { date: addDays(berlinDate(now), 10), time: "18:00", guestCount: 2, customer: { name: "Ana", phone: "+491700000000", email: `a${n}@example.com` }, ...extra }, `key-${n}-`.padEnd(30, "0"), now);
    return db.prepare("SELECT feedback_consent_at, locale, created_at, newsletter_opt_in FROM reservations WHERE id = ?").bind(String(result.reservation.id)).first();
  };
  const ticked = await book(1, { feedbackConsent: true, locale: "en" });
  assert.deepEqual([ticked.feedback_consent_at, ticked.locale, ticked.newsletter_opt_in], [ticked.created_at, "en", 0]);
  assert.deepEqual(Object.values(await book(2, { feedbackConsent: false, locale: "de" })).slice(0, 2), [null, "de"]);
  assert.deepEqual(Object.values(await book(3, { locale: "<script>" })).slice(0, 2), [null, "de"], "unknown language becomes German");
  await assert.rejects(book(4, { feedbackConsent: "yes" }), (error) => error.code === "INVALID_CONSENT");
});

test("the form has the optional, unticked checkbox in both languages and sends it", async () => {
  const form = await readFile(new URL("../components/reservation-experience.tsx", import.meta.url), "utf8");
  assert.ok(form.includes("Ja, ich möchte nach meinem Besuch eine kurze Feedback-E-Mail erhalten.") && form.includes("Yes, send me a short feedback email after my visit."));
  assert.match(form, /const emptyDetails = \{[^}]*feedback: false/);
  assert.match(form, /feedbackConsent: details\.feedback, locale/);
  assert.ok(!/<input[^>]*required[^>]*details\.feedback/.test(form));
});

// 4. Daily email: selection
test("only yesterday's guests with the tick and a visit status get the email", async () => {
  const db = await freshDb();
  for (const status of ["confirmed", "arrived", "seated", "completed"]) await visit(db, `${status}@example.com`, { status });
  for (const status of ["pending", "cancelled", "declined", "no_show"]) await visit(db, `${status}@example.com`, { status });
  await visit(db, "notick@example.com", { consent: false });
  await visit(db, "today@example.com", { date: "2027-01-15" });
  await visit(db, "older@example.com", { date: "2027-01-13" });
  await visit(db, "", {});
  await subscriber(db, "notick@example.com", "subscribed"); // newsletter only: no automatic feedback email
  assert.deepEqual(await run(db), { status: "done", sent: 4, failed: 0 });
  assert.deepEqual(recipients(), ["arrived@example.com", "completed@example.com", "confirmed@example.com", "seated@example.com"]);
});

test("sends only in the run that is 10:00 in Berlin, in winter and in summer, and only when switched on", async () => {
  const db = await freshDb(false);
  await visit(db, "winter@example.com");
  await visit(db, "summer@example.com", { date: "2027-07-14" });
  assert.equal(await getAutoSend(db), false, "off by default");
  assert.equal((await run(db)).status, "off");
  await setAutoSend(db, true);
  assert.equal((await run(db, new Date("2027-01-15T08:00:00Z"))).status, "not-due", "09:00 in winter");
  assert.equal((await run(db, new Date("2027-07-15T09:00:00Z"))).status, "not-due", "11:00 in summer");
  assert.equal(globalThis.__mails.length, 0);
  assert.equal((await run(db, new Date("2027-07-15T08:00:00Z"))).sent, 1);
  assert.deepEqual(recipients(), ["summer@example.com"]);
  assert.equal((await run(db)).sent, 1);
  const config = await readFile(new URL("../wrangler.production.jsonc", import.meta.url), "utf8");
  assert.match(config, /"crons": \["0 8 \* \* \*", "0 9 \* \* \*"\]/);
});

// 3. Nobody is asked twice
test("no double sends: second run, parallel runs, two bookings, later visits", async () => {
  const db = await freshDb();
  await visit(db, "twice@example.com"); await visit(db, "twice@example.com"); await visit(db, "other@example.com");
  await visit(db, "twice@example.com", { date: "2027-01-20" });
  await Promise.all([run(db), run(db)]);
  await run(db);
  await run(db, new Date("2027-01-21T09:00:00Z"));
  assert.deepEqual(recipients(), ["other@example.com", "twice@example.com"]);
  assert.equal((await feedbackLog(db)).length, 2);
  const stored = JSON.stringify((await db.prepare("SELECT * FROM review_requests").all()).results);
  assert.ok(!stored.includes("example.com") && !globalThis.__mails.some((mail) => stored.includes(linkIn(mail).slice(-48))), "only hashes are stored");
});

test("no double sends between the daily email and a campaign, in both directions", async () => {
  const db = await freshDb();
  await visit(db, "auto@example.com");
  await run(db);
  await visit(db, "manual@example.com", { date: "2027-01-10" });
  assert.deepEqual(await visitedRecipients(db, RANGE), ["manual@example.com"]);
  assert.equal((await campaign(db)).sent, 1);
  await visit(db, "manual@example.com");
  await run(db);
  assert.deepEqual(recipients(), ["auto@example.com", "manual@example.com"]);
  await assert.rejects(campaign(db), (error) => error.code === "NO_RECIPIENTS");
  // Asked by the daily email after the campaign was started, but before its turn came.
  await visit(db, "race@example.com");
  const started = await startCampaign(db, "S", "B", true, WINTER, RANGE);
  await run(db);
  const done = await continueCampaign(db, env, started.id, WINTER);
  assert.deepEqual([done.sent, done.skipped, recipients().filter((to) => to === "race@example.com").length], [0, 1, 1]);
});

test("a refused mail is logged and may be sent another time; after a timeout it is not repeated", async () => {
  const db = await freshDb();
  await visit(db, "refused@example.com"); await visit(db, "timeout@example.com");
  globalThis.__mailFailWhen = (mail) => new Error(mail.to.startsWith("timeout") ? "SMTP timeout" : "mailbox refused@example.com unavailable");
  assert.deepEqual(await run(db), { status: "done", sent: 0, failed: 2 });
  const log = await feedbackLog(db);
  assert.ok(log.every((row) => row.result === "failed" && row.detail && !row.detail.includes("@example.com")));
  globalThis.__mailFailWhen = null;
  assert.deepEqual(await visitedRecipients(db, RANGE), ["refused@example.com"]);
  await campaign(db);
  assert.deepEqual(recipients(), ["refused@example.com"]);
});

test("the log explains failures in plain German, without addresses", () => {
  const refused = (code) => failureText(providerError(Object.assign(new Error("guest@example.com"), { code })));
  assert.equal(refused("E_RECIPIENT_SUPPRESSED"), "Adresse nicht erreichbar oder gesperrt");
  assert.equal(refused("E_DAILY_LIMIT_EXCEEDED"), "Versandlimit erreicht");
  assert.equal(refused("E_INTERNAL_SERVER_ERROR"), "E-Mail-Dienst vorübergehend gestört");
  assert.equal(failureText(new SmtpError("SMTP timeout", 0, "data")), "Keine Antwort vom E-Mail-Dienst, Versand unklar");
  assert.match(refused("E_HEADER_NOT_ALLOWED"), /E_HEADER_NOT_ALLOWED/);
  assert.ok(!refused("E_HEADER_NOT_ALLOWED").includes("guest@"));
});

test("a campaign that hits the sending limit resumes without doubles", async () => {
  const db = await freshDb();
  for (let i = 0; i < 12; i++) await visit(db, `g${i}@example.com`);
  let allowed = 5;
  globalThis.__mailFailWhen = () => (allowed-- > 0 ? null : Object.assign(new Error("SMTP reply 450"), { code: 450 }));
  const paused = await campaign(db);
  assert.deepEqual([paused.status, paused.sent, paused.remaining], ["paused", 5, 7]);
  globalThis.__mailFailWhen = null;
  let state = paused;
  do state = await continueCampaign(db, env, paused.id, WINTER); while (state.status === "sending");
  assert.deepEqual([state.status, state.sent, new Set(recipients()).size, recipients().length], ["done", 12, 12, 12]);
});

// 2. Recipient choice
test("'Gäste mit Besuch': only guests with the tick (a newsletter subscription is not enough), visit in the range, nobody unsubscribed", async () => {
  const db = await freshDb();
  await visit(db, "tick@example.com", { date: "2027-01-01" });
  await visit(db, "sub@example.com", { consent: false, status: "arrived" }); await subscriber(db, "sub@example.com", "subscribed", "b".repeat(48));
  await visit(db, "both@example.com", { status: "completed" }); await visit(db, "both@example.com"); await subscriber(db, "both@example.com", "subscribed");
  await visit(db, "pendingsub@example.com", { consent: false }); await subscriber(db, "pendingsub@example.com", "pending");
  await visit(db, "gone@example.com"); await subscriber(db, "gone@example.com", "unsubscribed");
  await visit(db, "nothing@example.com", { consent: false });
  await visit(db, "outside@example.com", { date: "2026-12-31" });
  for (const status of ["pending", "cancelled", "declined", "no_show"]) await visit(db, `${status}@example.com`, { status });
  await subscriber(db, "novisit@example.com", "subscribed");
  assert.deepEqual(await visitedRecipients(db, RANGE), ["both@example.com", "tick@example.com"]);
  const done = await campaign(db);
  assert.deepEqual([done.intended, done.sent], [2, 2]);
  const mail = (to) => globalThis.__mails.find((m) => m.to === to);
  for (const to of ["tick@example.com", "both@example.com"]) {
    assert.match(linkIn(mail(to)), /\/api\/feedback\/unsubscribe/);
    assert.ok(mail(to).html.includes("bei Ihrer Reservierung zugestimmt"));
  }
});

test("cancelled or unsubscribed after the start of a campaign: skipped and not marked as asked", async () => {
  const db = await freshDb();
  const id = await visit(db, "late@example.com"); await visit(db, "left@example.com"); await subscriber(db, "left@example.com", "subscribed");
  const started = await startCampaign(db, "S", "B", true, WINTER, RANGE);
  await db.prepare("UPDATE reservations SET status = 'no_show' WHERE id = ?").bind(id).run();
  await db.prepare("UPDATE newsletter_subscribers SET status = 'unsubscribed'").run();
  const done = await continueCampaign(db, env, started.id, WINTER);
  assert.deepEqual([done.sent, done.skipped, globalThis.__mails.length], [0, 2, 0]);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM review_requests").first()).n, 0);
});

test("more than 100 guests are counted and filtered correctly", async () => {
  const db = await freshDb();
  for (let i = 0; i < 205; i++) await visit(db, `many${String(i).padStart(3, "0")}@example.com`);
  for (const i of ["000", "100", "204"]) await claimReviewRequest(db, `many${i}@example.com`, "auto");
  assert.equal((await visitedRecipients(db, RANGE)).length, 202);
  assert.equal((await startCampaign(db, "S", "B", true, WINTER, RANGE)).intended, 202);
});

test("date range: only valid, past and at most one year", () => {
  assert.deepEqual(parseVisitRange("2027-01-01", YESTERDAY, WINTER), RANGE);
  for (const [from, to] of [["2027-01-01", "2027-01-15"], ["2027-01-10", "2027-01-09"], ["2025-01-01", YESTERDAY], ["2027-02-30", YESTERDAY], ["' OR 1=1 --", YESTERDAY], [undefined, null]])
    assert.throws(() => parseVisitRange(from, to, WINTER), (error) => error.status === 400);
});

// Unsubscribe
test("one click on the link unsubscribes; that person never gets another feedback email", async () => {
  const db = await freshDb();
  await visit(db, "stop@example.com");
  await run(db);
  const link = linkIn(globalThis.__mails[0]);
  assert.match(await (await unsubscribe(new Request(link))).text(), /Sie sind abgemeldet/);
  assert.ok((await db.prepare("SELECT unsubscribed_at FROM review_requests").first()).unsubscribed_at);
  assert.match(await (await unsubscribePost(new Request(link, { method: "POST", body: "List-Unsubscribe=One-Click" }))).text(), /Sie sind abgemeldet/);
  for (const bad of ["", "test", "' OR 1=1 --", "0".repeat(48)]) assert.match(await (await unsubscribe(new Request(`https://x/api/feedback/unsubscribe?token=${encodeURIComponent(bad)}`))).text(), /ungültig/);
  await visit(db, "stop@example.com", { date: "2027-01-20" });
  await run(db, new Date("2027-01-21T09:00:00Z"));
  assert.deepEqual(await visitedRecipients(db, { from: "2027-01-01", to: "2027-01-31" }), []);
  assert.equal(globalThis.__mails.length, 1);
});

test("someone who left the newsletter gets neither the daily email nor a campaign", async () => {
  const db = await freshDb();
  await visit(db, "news@example.com"); await subscriber(db, "news@example.com", "subscribed", "c".repeat(48));
  await newsletterUnsubscribe(new Request(`https://x/api/newsletter/unsubscribe?token=${"c".repeat(48)}`, { method: "POST" }));
  await run(db);
  assert.deepEqual([globalThis.__mails.length, await visitedRecipients(db, RANGE)], [0, []]);
});

test("a guest withdraws before the visit: the admin button stops the email for all their bookings and keeps a note", async () => {
  const db = await freshDb(), path = "/api/admin/reservations/feedback";
  const id = await visit(db, "late@example.com"), second = await visit(db, "late@example.com", { date: "2027-01-10" });
  await visit(db, "other@example.com");
  const started = await startCampaign(db, "S", "B", true, WINTER, { from: "2027-01-10", to: "2027-01-10" });
  const post = (body, key) => withdraw(req("POST", path, body, key));
  assert.equal((await post({ id }, "wrong")).status, 401);
  const foreign = new Request(`http://test${path}`, { method: "POST", headers: { ...sessionHeaders(`http://test${path}`, ADMIN), origin: "https://evil.example", "content-type": "application/json" }, body: JSON.stringify({ id }) });
  assert.equal((await withdraw(foreign)).status, 403);
  for (const bad of [{}, { id: 1 }, { id: "" }, { id: "x".repeat(101) }]) assert.equal((await post(bad)).status, 400);
  assert.equal((await post({ id: "' OR 1=1 --" })).status, 404);
  const detail = async (which) => (await bookings(req("GET", `/api/admin/reservations?id=${which}`))).json();
  assert.ok((await detail(id)).reservation.feedback_consent_at, "nothing changed so far");
  assert.deepEqual(await (await post({ id })).json(), { withdrawn: 2 });
  assert.deepEqual(await (await post({ id })).json(), { withdrawn: 0 }, "a second click changes nothing");
  for (const which of [id, second]) {
    const { reservation, events } = await detail(which);
    assert.deepEqual([reservation.feedback_consent_at, reservation.status, reservation.version], [null, "confirmed", 0]);
    assert.deepEqual(events.map((event) => [event.reason, event.actor]), [["Feedback-E-Mail abbestellt (Zustimmung vom 01.01.2027)", "owner"]]);
  }
  await run(db);
  assert.equal((await continueCampaign(db, env, started.id, WINTER)).skipped, 1);
  assert.deepEqual(recipients(), ["other@example.com"]);
});

test("clearing a booking without an address does not touch other bookings without an address", async () => {
  const db = await freshDb(), id = await visit(db, ""), other = await visit(db, "");
  await withdraw(req("POST", "/api/admin/reservations/feedback", { id }));
  const left = await db.prepare("SELECT id FROM reservations WHERE feedback_consent_at IS NOT NULL").all();
  assert.deepEqual(left.results.map((row) => row.id), [other]);
});

test("both privacy pages describe the feedback email and name Cloudflare as the mail sender", async () => {
  const page = async (path) => (await readFile(new URL(`../${path}`, import.meta.url), "utf8")).replace(/\s+/g, " ");
  const de = await page("app/datenschutz/page.tsx"), en = await page("app/en/datenschutz/page.tsx");
  for (const part of ["Feedback-E-Mail nach Ihrem Besuch (freiwillig)", "Art. 6 Abs. 1 lit. a DSGVO und § 7 Abs. 2 Nr. 2 UWG", "Abmelde-Link in der E-Mail oder formlos", "Prüfsumme (Hash)", "An Cloudflare für den Website-Betrieb und den E-Mail-Versand"]) assert.ok(de.includes(part), part);
  for (const part of ["Feedback email after your visit (optional)", "Art. 6(1)(a) GDPR and § 7(2) no. 2 UWG", "unsubscribe link in the email or by writing", "checksum (hash)", "To Cloudflare for website operation and sending email"]) assert.ok(en.includes(part), part);
  assert.ok(!/E-Mail-Versand über IONOS|IONOS für den E-Mail-Versand/.test(de) && !/IONOS for sending email/.test(en));
});

// Text
test("German text as agreed, English for /en bookings, name escaped, both options, no incentive", async () => {
  const link = `https://bailamos-waldcafe.de/api/feedback/unsubscribe?token=${"a".repeat(48)}`;
  const de = feedbackMessage({ email: "a@example.com", name: "Ana\r\nBcc: x <b>", locale: "de" }, link), en = feedbackMessage({ email: "a@example.com", name: "Ana", locale: "en" }, link);
  assert.equal(de.subject, "Danke für Ihren Besuch im Bailamos! 🌮");
  assert.equal(de.text, `Hallo Ana Bcc: x <b>,

vielen Dank, dass Sie gestern bei uns waren! Wir hoffen, es hat Ihnen geschmeckt.

Ihre Meinung hilft uns sehr – als neues Restaurant und für andere Gäste:

⭐ Bewerten Sie uns auf Google (30 Sekunden):
${REVIEW}

💬 Lieber direkt? Antworten Sie einfach auf diese E-Mail – wir lesen jede Nachricht.

Bis bald im Bailamos Waldcafé!
Ihr Bailamos-Team · 03381 2181443 · bailamos-waldcafe.de

Sie erhalten diese E-Mail, weil Sie bei Ihrer Reservierung zugestimmt haben. Abmelden: ${link}`);
  assert.ok(de.html.includes("&lt;b&gt;") && !de.html.includes("<b>") && de.html.includes(REVIEW) && de.html.includes("Antworten Sie einfach"));
  for (const [mail, label] of [[de, "⭐ Auf Google bewerten"], [en, "⭐ Review us on Google"]]) {
    assert.ok(mail.html.includes(`href="${REVIEW}"`) && mail.html.includes(`>${label}</a>`), "Google button");
    assert.ok(!mail.html.replace(/<[^>]*>/g, "").includes("https://"), "no long link to read in the designed email");
  }
  assert.match(en.subject, /^Thank you/);
  for (const part of ["Hello Ana,", REVIEW, "reply to this email", `Unsubscribe: ${link}`]) assert.ok(en.text.includes(part));
  for (const mail of [de, en]) assert.ok(!/Rabatt|Gutschein|gratis|discount|voucher|free /i.test(mail.text));
  const raw = buildMessage({ name: "Bailamos", address: "info@bailamos-waldcafe.de" }, de);
  assert.ok(raw.includes(`List-Unsubscribe: <${link}>\r\n`) && raw.includes("List-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n") && !/^Bcc:/m.test(raw));
  const db = await freshDb();
  await visit(db, "en@example.com", { locale: "en" }); await visit(db, "old@example.com", { locale: null });
  await run(db);
  assert.match(globalThis.__mails.find((m) => m.to === "en@example.com").text, /^Hello/);
  assert.match(globalThis.__mails.find((m) => m.to === "old@example.com").text, /^Hallo/);
});

// Admin routes
test("admin routes: login needed, only the admin switches or sends, input checked, log shown", async () => {
  const db = await freshDb(false), path = "/api/admin/newsletter/feedback";
  for (const response of [await feedbackState(req("GET", path, null, "wrong")), await feedbackSwitch(req("POST", path, { autoSend: true }, "wrong")), await sendState(req("GET", `/api/admin/newsletter/send?audience=visited&from=2026-01-01&to=2026-01-02`, null, "wrong"))]) assert.equal(response.status, 401);
  assert.equal((await feedbackState(req("GET", path, null, STAFF))).status, 403);
  assert.equal((await feedbackSwitch(req("POST", path, { autoSend: true }, STAFF))).status, 403);
  const foreign = new Request(`http://test${path}`, { method: "POST", headers: { ...sessionHeaders(`http://test${path}`, ADMIN), origin: "https://evil.example", "content-type": "application/json" }, body: '{"autoSend":true}' });
  assert.equal((await feedbackSwitch(foreign)).status, 403);
  for (const body of [{}, { autoSend: "true" }, { autoSend: 1 }]) assert.equal((await feedbackSwitch(req("POST", path, body))).status, 400);
  assert.deepEqual(await (await feedbackState(req("GET", path))).json(), { autoSend: false, log: [] });
  assert.deepEqual(await (await feedbackSwitch(req("POST", path, { autoSend: true }))).json(), { autoSend: true });
  const id = await visit(db, "log@example.com");
  await run(db);
  const { autoSend, log } = await (await feedbackState(req("GET", path))).json();
  assert.deepEqual([autoSend, log[0].reservation_id, log[0].result, log[0].created_at, log[0].customer_name], [true, id, "sent", WINTER.toISOString(), "Ana Gast"]);
  assert.deepEqual(await (await feedbackSwitch(req("POST", path, { autoSend: false }))).json(), { autoSend: false });
});

test("send route: count before sending, preview and start for 'Gäste mit Besuch'", async () => {
  const db = await freshDb(), day = addDays(berlinDate(), -2), range = { audience: "visited", from: day, to: day };
  await visit(db, "a@example.com", { date: day }); await visit(db, "b@example.com", { date: day });
  await subscriber(db, "sub@example.com", "subscribed");
  const get = async (query) => (await sendState(req("GET", `/api/admin/newsletter/send?${new URLSearchParams(query)}`))).json();
  assert.deepEqual(await get(range), { visited: 2 });
  assert.equal((await get({ audience: "visited", from: day, to: berlinDate() })).code, "INVALID_RANGE");
  assert.equal((await get({ audience: "everyone" })).code, "INVALID_AUDIENCE");
  const post = async (body) => (await send(req("POST", "/api/admin/newsletter/send", { subject: "S", body: "B", ...body }))).json();
  assert.equal((await post({ mode: "preview", ...range })).recipients, 2);
  assert.equal((await post({ mode: "preview" })).recipients, 1);
  assert.equal((await post({ mode: "start", audience: "visited" })).code, "INVALID_RANGE");
  assert.equal((await post({ mode: "start", ...range })).campaign.intended, 2);
});

test("storage limit: addresses of old visit campaigns are removed, newer and newsletter ones stay", async () => {
  const db = await freshDb();
  await visit(db, "a@example.com");
  await campaign(db);
  await clearOldVisitRecipients(db, YESTERDAY);
  const left = async () => (await db.prepare("SELECT COUNT(*) AS n FROM newsletter_sends").first()).n;
  assert.equal(await left(), 1);
  await clearOldVisitRecipients(db, "2027-01-15");
  assert.equal(await left(), 0);
});
