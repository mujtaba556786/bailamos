// Newsletter campaigns: every confirmed subscriber is reached, in batches, exactly once; provider limits pause
// and resume without duplicates; the same email is refused within 30 minutes unless overridden; only admins
// send to everyone. Mail is recorded by a stub (scripts/test-hooks), never sent; the database is in memory.
// Run: npm run test:newsletter-send
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { env } from "cloudflare:workers";
import {
  BATCH_SIZE, MAX_ATTEMPTS, startCampaign, continueCampaign, cancelCampaign, previewCampaign, findDuplicate,
  activeCampaign, listCampaigns, cleanSubject, cleanBody, isProviderLimit, countConfirmed, newCampaignId, summarize,
} from "../lib/newsletter-send.ts";
import { buildMessage } from "../lib/mail.ts";
import { GET as sendState, POST as send } from "../app/api/admin/newsletter/send/route.ts";
import { GET as listRoute } from "../app/api/admin/newsletter/route.ts";
import { primeSessions, sessionHeaders } from "./helpers/admin-session.mjs";

const ADMIN = "test-admin-key-0123456789", STAFF = "test-staff-key-0123456789";
const T0 = new Date("2026-12-01T17:00:00Z");
const minutes = (n) => new Date(T0.getTime() + n * 60_000);
const SUBJECT = "🎄 Wir haben geöffnet!", BODY = "Liebe Gäste,\n\nwir freuen uns auf euch.";
const instances = [];
after(() => Promise.all(instances.map((mf) => mf.dispose())));
beforeEach(() => { globalThis.__mails = []; globalThis.__mailFail = false; globalThis.__mailFailWhen = null; delete env.NEWSLETTER_DRY_RUN; });

async function freshDb({ confirmed = 0, pending = 0, unsubscribed = 0 } = {}) {
  const mf = new Miniflare({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', d1Databases: ["DB"] });
  instances.push(mf);
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    for (const statement of sql.split("--> statement-breakpoint").filter((value) => value.replace(/--.*$/gm, "").trim())) await db.prepare(statement).run();
  }
  const add = (email, status, token = null) => db.prepare(`INSERT INTO newsletter_subscribers (email,name,status,consent_source,consent_at,created_at,updated_at,unsubscribe_token)
    VALUES (?,?,?,'website',?,?,?,?)`).bind(email, "Gast", status, T0.toISOString(), T0.toISOString(), T0.toISOString(), token).run();
  for (let i = 1; i <= confirmed; i++) await add(`guest${String(i).padStart(3, "0")}@example.invalid`, "subscribed", i % 2 ? `${"a".repeat(46)}${String(i).padStart(2, "0")}` : null);
  for (let i = 1; i <= pending; i++) await add(`pending${i}@example.invalid`, "pending");
  for (let i = 1; i <= unsubscribed; i++) await add(`gone${i}@example.invalid`, "unsubscribed");
  env.DB = db; env.ADMIN_API_KEY = ADMIN; env.STAFF_ADMIN_KEY = STAFF;
  await primeSessions(db);
  return db;
}

async function runToEnd(db, id, now = T0) {
  let campaign, calls = 0;
  do {
    const before = globalThis.__mails.length;
    campaign = await continueCampaign(db, env, id, now);
    assert.ok(globalThis.__mails.length - before <= BATCH_SIZE, "one call never sends more than one batch");
    calls += 1;
    assert.ok(calls < 100, "campaign must finish");
  } while (campaign.status === "sending");
  return { campaign, calls };
}
const recipients = () => globalThis.__mails.map((mail) => mail.to);
const limitError = () => Object.assign(new Error("SMTP unexpected reply 450"), { code: 450 });
const req = (method, body, key = ADMIN, path = "/api/admin/newsletter/send") =>
  new Request(`http://test${path}`, { method, headers: { ...sessionHeaders(`http://test${path}`, key), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

test("a campaign reaches every confirmed subscriber exactly once, in batches, and only confirmed ones", async () => {
  const db = await freshDb({ confirmed: 45, pending: 3, unsubscribed: 2 });
  const started = await startCampaign(db, SUBJECT, BODY, false, T0);
  assert.equal(started.intended, 45);
  assert.equal(started.remaining, 45);
  const { campaign, calls } = await runToEnd(db, started.id);
  assert.equal(calls, Math.ceil(45 / BATCH_SIZE));
  assert.deepEqual({ status: campaign.status, sent: campaign.sent, failed: campaign.failed, remaining: campaign.remaining }, { status: "done", sent: 45, failed: 0, remaining: 0 });
  assert.equal(new Set(recipients()).size, 45);
  assert.equal(recipients().length, 45);
  assert.ok(recipients().every((to) => to.startsWith("guest")));
  assert.ok(globalThis.__mails.every((mail) => /unsubscribe\?token=[a-f0-9]{48}/.test(mail.text)), "every mail has its own unsubscribe link");
  assert.equal(await activeCampaign(db), null);
  const [row] = await listCampaigns(db);
  assert.deepEqual({ intended: row.intended, sent: row.sent, failed: row.failed, status: row.status }, { intended: 45, sent: 45, failed: 0, status: "done" });
});

test("23 recipients: the old bug (11 sent, then silent stop) cannot happen — failures are retried and reported", async () => {
  const db = await freshDb({ confirmed: 23 });
  const flaky = new Map();
  // Some addresses fail once (temporary), one always fails (e.g. mailbox does not exist).
  globalThis.__mailFailWhen = (message) => {
    if (message.to === "guest007@example.invalid") return new Error("SMTP unexpected reply 550");
    if (["guest003@example.invalid", "guest015@example.invalid"].includes(message.to) && !flaky.get(message.to)) { flaky.set(message.to, true); return new Error("SMTP timeout"); }
    return null;
  };
  const started = await startCampaign(db, SUBJECT, BODY, false, T0);
  const { campaign } = await runToEnd(db, started.id);
  assert.deepEqual({ status: campaign.status, sent: campaign.sent, failed: campaign.failed, intended: campaign.intended }, { status: "done", sent: 22, failed: 1, intended: 23 });
  const row = await db.prepare("SELECT status, attempts, error FROM newsletter_sends WHERE campaign_id = ? AND email = 'guest007@example.invalid'").bind(started.id).first();
  assert.deepEqual(row, { status: "failed", attempts: MAX_ATTEMPTS, error: "SMTP unexpected reply 550" });
  assert.equal(recipients().filter((to) => to === "guest003@example.invalid").length, 1, "a retried address is mailed once successfully");
});

test("provider limit (SMTP 450) pauses the campaign at once; resuming reaches the rest with no duplicates", async () => {
  const db = await freshDb({ confirmed: 23 });
  let allowed = 11;
  globalThis.__mailFailWhen = () => (allowed-- > 0 ? null : limitError());
  const started = await startCampaign(db, SUBJECT, BODY, false, T0);
  const first = await runToEnd(db, started.id);
  assert.deepEqual({ status: first.campaign.status, sent: first.campaign.sent, failed: first.campaign.failed, remaining: first.campaign.remaining },
    { status: "paused", sent: 11, failed: 0, remaining: 12 });
  assert.equal(first.campaign.lastError, "SMTP unexpected reply 450");
  assert.equal(globalThis.__mails.length, 11);
  assert.equal((await activeCampaign(db)).id, started.id, "a paused campaign stays open for Fortsetzen");
  const retryRows = await db.prepare("SELECT MAX(attempts) AS a FROM newsletter_sends WHERE campaign_id = ? AND status = 'retry'").bind(started.id).first();
  assert.equal(retryRows.a, 0, "a limit refusal is not counted as a failed attempt");
  await assert.rejects(startCampaign(db, "Anderes Thema", "Anderer Text", false, minutes(1)), (error) => error.code === "CAMPAIGN_ACTIVE");
  globalThis.__mailFailWhen = null;
  const second = await runToEnd(db, started.id, minutes(61));
  assert.deepEqual({ status: second.campaign.status, sent: second.campaign.sent, failed: second.campaign.failed }, { status: "done", sent: 23, failed: 0 });
  assert.equal(recipients().length, 23);
  assert.equal(new Set(recipients()).size, 23, "nobody received the email twice");
});

test("isProviderLimit recognises temporary SMTP refusals by code or by message", () => {
  assert.equal(isProviderLimit(limitError()), true);
  assert.equal(isProviderLimit(new Error("SMTP unexpected reply 421")), true);
  assert.equal(isProviderLimit(new Error("SMTP unexpected reply 550")), false);
  assert.equal(isProviderLimit(new Error("SMTP timeout")), false);
  assert.equal(isProviderLimit(null), false);
});

test("the same email within 30 minutes is refused, also with other spacing or subject case; override and later sends work", async () => {
  const db = await freshDb({ confirmed: 3 });
  const first = await startCampaign(db, SUBJECT, BODY, false, T0);
  await runToEnd(db, first.id);
  await assert.rejects(startCampaign(db, SUBJECT, BODY, false, minutes(2)), (error) => error.code === "DUPLICATE_CAMPAIGN" && error.status === 409 && error.details.duplicate.sent === 3);
  await assert.rejects(startCampaign(db, `  ${SUBJECT.toUpperCase()} `, BODY.replace("\n\n", "\n \n"), false, minutes(2)), (error) => error.code === "DUPLICATE_CAMPAIGN");
  assert.equal((await previewCampaign(db, SUBJECT, BODY, minutes(2))).duplicate.id, first.id);
  const forced = await startCampaign(db, SUBJECT, BODY, true, minutes(3));
  assert.notEqual(forced.id, first.id);
  await cancelCampaign(db, forced.id, minutes(3));
  assert.equal(await findDuplicate(db, SUBJECT, BODY, minutes(45)), null, "after 30 minutes the same text may be sent again");
  assert.equal(await findDuplicate(db, SUBJECT, "Ein ganz anderer Text", minutes(2)), null);
});

test("an older send (before campaigns were stored) with the same subject also counts as duplicate", async () => {
  const db = await freshDb({ confirmed: 2 });
  await db.prepare("INSERT INTO newsletter_sends (campaign_id, email, sent_at, subject) VALUES ('EV-00000000000000aa', 'guest001@example.invalid', ?, ?)").bind(T0.toISOString(), SUBJECT).run();
  const duplicate = await findDuplicate(db, SUBJECT, BODY, minutes(2));
  assert.deepEqual(duplicate, { id: "EV-00000000000000aa", createdAt: T0.toISOString(), sent: 1 });
  const history = await listCampaigns(db);
  assert.deepEqual({ legacy: history[0].legacy, sent: history[0].sent, intended: history[0].intended }, { legacy: true, sent: 1, intended: null });
});

test("two simultaneous starts create only one campaign", async () => {
  const db = await freshDb({ confirmed: 5 });
  const results = await Promise.allSettled([startCampaign(db, SUBJECT, BODY, false, T0), startCampaign(db, "Zweiter Betreff", BODY, false, T0)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "CAMPAIGN_ACTIVE");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM newsletter_campaigns").first()).n, 1);
});

test("someone who unsubscribes during a send is skipped; cancel stops the rest", async () => {
  const db = await freshDb({ confirmed: 25 });
  const started = await startCampaign(db, SUBJECT, BODY, false, T0);
  await db.prepare("UPDATE newsletter_subscribers SET status = 'unsubscribed' WHERE email = 'guest005@example.invalid'").run();
  const firstBatch = await continueCampaign(db, env, started.id, T0);
  assert.equal(firstBatch.skipped, 1);
  assert.ok(!recipients().includes("guest005@example.invalid"));
  const cancelled = await cancelCampaign(db, started.id, minutes(1));
  assert.deepEqual({ status: cancelled.status, sent: cancelled.sent, remaining: cancelled.remaining }, { status: "cancelled", sent: 9, remaining: 0 });
  assert.equal(await activeCampaign(db), null);
  assert.equal((await continueCampaign(db, env, started.id, minutes(2))).processed, 0, "a cancelled campaign sends nothing more");
  assert.equal((await cancelCampaign(db, started.id)).status, "cancelled");
  await assert.rejects(cancelCampaign(db, newCampaignId()), (error) => error.status === 404);
  await assert.rejects(continueCampaign(db, env, newCampaignId()), (error) => error.status === 404);
  await assert.rejects(summarize(db, newCampaignId()), (error) => error.status === 404);
});

test("rows left 'sending' by a request that died are retried after a few minutes, not lost", async () => {
  const db = await freshDb({ confirmed: 3 });
  const started = await startCampaign(db, SUBJECT, BODY, false, T0);
  await db.prepare("UPDATE newsletter_sends SET status = 'sending', sent_at = ? WHERE campaign_id = ?").bind(T0.toISOString(), started.id).run();
  const blocked = await continueCampaign(db, env, started.id, minutes(1));
  assert.deepEqual({ processed: blocked.processed, status: blocked.status }, { processed: 0, status: "sending" });
  const { campaign } = await runToEnd(db, started.id, minutes(10));
  assert.equal(campaign.sent, 3);
});

test("no recipients or empty text: nothing is created", async () => {
  const db = await freshDb({ pending: 2 });
  assert.equal(await countConfirmed(db), 0);
  await assert.rejects(startCampaign(db, SUBJECT, BODY, false, T0), (error) => error.code === "NO_RECIPIENTS");
  await assert.rejects(startCampaign(db, "", BODY, false, T0), (error) => error.code === "INVALID_REQUEST");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM newsletter_campaigns").first()).n, 0);
});

test("dry-run mode records the send but delivers no mail", async () => {
  const db = await freshDb({ confirmed: 4 });
  env.NEWSLETTER_DRY_RUN = "1";
  const started = await startCampaign(db, SUBJECT, BODY, false, T0);
  const { campaign } = await runToEnd(db, started.id);
  assert.equal(campaign.sent, 4);
  assert.equal(globalThis.__mails.length, 0);
});

test("subject and body: line breaks cannot inject mail headers, HTML is escaped", () => {
  assert.equal(cleanSubject("Hallo\r\nBcc: victim@example.com"), "Hallo Bcc: victim@example.com");
  assert.equal(cleanSubject(42), "");
  assert.equal(cleanSubject("x".repeat(200)).length, 150);
  assert.equal(cleanBody("a\r\nb\u0000c\t"), "a\nbc");
  assert.equal(cleanBody(null), "");
  const raw = buildMessage({ name: "Bailamos", address: "info@bailamos-waldcafe.de" }, { to: "a@example.invalid", subject: "Hi\r\nBcc: x@example.com", text: "t" });
  assert.ok(!/^Bcc:/m.test(raw), "no injected Bcc header");
});

test("routes: admin sends; staff cannot preview/start; live count, test-mail rules, history and sanitising", async () => {
  const db = await freshDb({ confirmed: 12, pending: 1 });
  for (const mode of ["preview", "start", "continue", "cancel"]) {
    const response = await send(req("POST", { mode, subject: SUBJECT, body: BODY, campaignId: "EV-0000000000000000" }, STAFF));
    assert.equal(response.status, 403, `staff must not ${mode}`);
  }
  assert.equal((await send(req("POST", { mode: "start", subject: SUBJECT, body: BODY }, "wrong-key"))).status, 401);
  const state = await (await sendState(req("GET"))).json();
  assert.deepEqual(state, { confirmed: 12, active: null, dryRun: false });
  await db.prepare("UPDATE newsletter_subscribers SET status = 'subscribed' WHERE email = 'pending1@example.invalid'").run();
  const preview = await (await send(req("POST", { mode: "preview", subject: SUBJECT, body: BODY }))).json();
  assert.equal(preview.recipients, 13, "the confirm dialog gets the live count, not the page-load count");
  const started = await (await send(req("POST", { mode: "start", subject: `${SUBJECT}\r\nBcc: x@example.com`, body: `<script>alert(1)</script>\n\n${BODY}` }))).json();
  assert.equal(started.campaign.intended, 13);
  let campaign = started.campaign;
  while (campaign.status === "sending") campaign = (await (await send(req("POST", { mode: "continue", campaignId: campaign.id }))).json()).campaign;
  assert.deepEqual({ status: campaign.status, sent: campaign.sent }, { status: "done", sent: 13 });
  assert.ok(globalThis.__mails.every((mail) => !/[\r\n]/.test(mail.subject) && !mail.html.includes("<script>") && mail.html.includes("&lt;script&gt;")));
  const again = await send(req("POST", { mode: "start", subject: `${SUBJECT}\r\nBcc: x@example.com`, body: `<script>alert(1)</script>\n\n${BODY}` }));
  assert.equal(again.status, 409);
  assert.equal((await again.json()).code, "DUPLICATE_CAMPAIGN");
  assert.equal((await send(req("POST", { mode: "continue", campaignId: "../etc" }))).status, 400);
  assert.equal((await send(req("POST", { mode: "start", subject: " ", body: BODY }))).status, 400);
  assert.equal((await send(req("POST", { mode: "bogus" }))).status, 400);
  // Test mails: only to info@ or a confirmed subscriber.
  globalThis.__mails = [];
  assert.equal((await send(req("POST", { mode: "test", to: "info@bailamos-waldcafe.de", subject: SUBJECT, body: BODY }))).status, 200);
  assert.equal(globalThis.__mails[0].subject, `[TEST] ${SUBJECT}`);
  assert.equal((await send(req("POST", { mode: "test", to: "stranger@example.com", subject: SUBJECT, body: BODY }))).status, 403);
  assert.equal((await send(req("POST", { mode: "test", to: "not-an-email", subject: SUBJECT, body: BODY }))).status, 400);
  assert.equal((await send(req("POST", { mode: "test", to: "info@bailamos-waldcafe.de", subject: "", body: BODY }))).status, 400);
  // History with planned / sent / failed.
  const list = await (await listRoute(req("GET", null, ADMIN, "/api/admin/newsletter"))).json();
  assert.deepEqual({ intended: list.campaigns[0].intended, sent: list.campaigns[0].sent, failed: list.campaigns[0].failed }, { intended: 13, sent: 13, failed: 0 });
  assert.equal(list.subscribers.length, 13);
});

test("routes: cancel works, and starting a send is rate limited per admin", async () => {
  const db = await freshDb({ confirmed: 2 });
  const started = (await (await send(req("POST", { mode: "start", subject: "A", body: "B" }))).json()).campaign;
  const cancelled = await (await send(req("POST", { mode: "cancel", campaignId: started.id }))).json();
  assert.equal(cancelled.campaign.status, "cancelled");
  let last;
  for (let i = 0; i < 11; i++) {
    last = await send(req("POST", { mode: "start", subject: `Betreff ${i}`, body: "Text" }));
    const json = await last.clone().json();
    if (json.campaign) await cancelCampaign(db, json.campaign.id);
  }
  assert.equal(last.status, 429);
});
