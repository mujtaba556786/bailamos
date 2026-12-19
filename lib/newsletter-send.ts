import { sendMail, type MailEnv, type MailMessage } from './mail.ts';
import { button, esc, heading, layout } from './reservation-mail.ts';
import { digest } from './booking-service.ts';
import { BookingError } from './booking-policy.ts';
import { claimReviewRequest, feedbackUnsubscribeUrl, mayHaveBeenSent, releaseReviewRequest, visitedRecipients, visitorStillAllowed, type VisitRange } from './review-requests.ts';

// Event emails to confirmed subscribers.
//
// How a send works:
// 1. start: the server creates a campaign and queues one row per confirmed subscriber (a snapshot),
//    so the planned count is exact and the text cannot change while it is being sent.
// 2. continue: each call sends the next small batch. Every recipient gets a row with its outcome
//    (sent / retry / failed / skipped), so nobody is mailed twice and nobody is silently left out.
// 3. If the mail provider says "limit reached" (SMTP 421/450/451/452, e.g. IONOS hourly cap), the batch
//    stops at once and the campaign is paused; "Fortsetzen" later continues the same campaign.
// Recipients: all confirmed subscribers, or "Gäste mit Besuch" (a date range). The second kind is a review request:
// each person gets at most one ever (lib/review-requests.ts), whether from a campaign or from the daily email.
// The same subject + text within DUPLICATE_WINDOW_MINUTES is refused unless the admin overrides it.
const SITE_URL = 'https://bailamos-waldcafe.de';
export const BATCH_SIZE = 10;
export const MAX_ATTEMPTS = 3;
export const DUPLICATE_WINDOW_MINUTES = 30;
const STALE_CLAIM_MS = 5 * 60 * 1000;

export type CampaignEnv = MailEnv & { NEWSLETTER_DRY_RUN?: string };
export type CampaignStatus = 'sending' | 'paused' | 'done' | 'cancelled';
export type CampaignSummary = {
  id: string; subject: string; audience: string; status: CampaignStatus; intended: number; sent: number; failed: number;
  remaining: number; skipped: number; lastError: string | null; createdAt: string; finishedAt: string | null;
};
type CampaignRow = { id: string; subject: string; body: string; audience: string; visit_from: string | null; visit_to: string | null; status: CampaignStatus; intended: number; last_error: string | null; created_at: string; finished_at: string | null };
export type DuplicateInfo = { id: string; createdAt: string; sent: number };

function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function newCampaignId() {
  return `EV-${randomToken().slice(0, 16)}`;
}

// Subject: one line only. CR/LF would otherwise end the Subject header and allow injected headers (e.g. Bcc).
export function cleanSubject(value: unknown) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 150) : '';
}

// Body: keeps line breaks and tabs, drops other control characters. HTML is escaped when the mail is built.
export function cleanBody(value: unknown) {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 10000) : '';
}

// Whitespace and subject case do not make a "different" email.
export function fingerprintOf(subject: string, body: string) {
  return digest(`${subject.toLowerCase().replace(/\s+/g, ' ').trim()}\n${body.replace(/\s+/g, ' ').trim()}`);
}

function replyCode(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'number') return code;
  return Number(/reply (\d{3})/.exec(error instanceof Error ? error.message : '')?.[1] ?? 0);
}

// Temporary refusals by the mail server: sending limit reached or server busy. Retrying right away does not help.
export function isProviderLimit(error: unknown) {
  return [421, 450, 451, 452].includes(replyCode(error));
}

function errorText(error: unknown) {
  return (error instanceof Error ? error.message : 'Unbekannter Fehler').slice(0, 120);
}

const SUBSCRIBER_REASON = 'Sie erhalten diese E-Mail, weil Sie sich für Events und Angebote angemeldet haben.';
const FEEDBACK_REASON = 'Sie erhalten diese E-Mail, weil Sie bei Ihrer Reservierung zugestimmt haben.';
function eventMessage(to: string, subject: string, body: string, unsubscribeUrl: string, reason = SUBSCRIBER_REASON): MailMessage {
  const paragraphs = body.split(/\n{2,}/).map(part => `<p style="margin:0 0 14px">${esc(part.trim()).replace(/\n/g, '<br>')}</p>`).join('');
  const html = layout(`${heading(subject)}${paragraphs}${button('Zur Website / Visit the website', SITE_URL)}<p style="margin:24px 0 0;font-size:12px;color:#6b6f66">${esc(reason)} <a href="${esc(unsubscribeUrl)}" style="color:#a52520">Abmelden / Unsubscribe</a></p>`);
  const text = `${subject}\n\n${body}\n\n---\nAbmelden / Unsubscribe: ${unsubscribeUrl}`;
  return { to, subject, text, html };
}

// Local testing: NEWSLETTER_DRY_RUN=1 logs instead of sending. Never set it in production.
export function dryRunActive(env: CampaignEnv) {
  return env.NEWSLETTER_DRY_RUN === '1';
}

export async function deliver(env: CampaignEnv, message: MailMessage) {
  if (dryRunActive(env)) {
    console.info(`[newsletter dry-run] would send "${message.subject}" to ${message.to.replace(/^(.).*@/, '$1***@')}`);
    return;
  }
  await sendMail(env, message);
}

// Sends a single test email, for example to info@ before a real send.
export async function sendEventTest(env: MailEnv, to: string, subject: string, body: string) {
  await sendMail(env, eventMessage(to, `[TEST] ${subject}`, body, `${SITE_URL}/api/newsletter/unsubscribe?token=test`));
}

// How many confirmed subscribers a campaign would reach right now.
export async function countConfirmed(db: D1Database) {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE status = 'subscribed'").first<{ n: number }>();
  return row?.n ?? 0;
}

async function getCampaign(db: D1Database, id: string) {
  return db.prepare('SELECT id, subject, body, audience, visit_from, visit_to, status, intended, last_error, created_at, finished_at FROM newsletter_campaigns WHERE id = ?').bind(id).first<CampaignRow>();
}

// Counts the recipient rows, stores the totals on the campaign and closes it when nothing is left.
export async function summarize(db: D1Database, id: string, now = new Date()): Promise<CampaignSummary> {
  const campaign = await getCampaign(db, id);
  if (!campaign) throw new BookingError(404, 'CAMPAIGN_NOT_FOUND', 'Aussendung nicht gefunden.');
  const counts = await db.prepare(`SELECT
      SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) AS skipped,
      SUM(CASE WHEN status IN ('queued', 'retry', 'sending') THEN 1 ELSE 0 END) AS remaining
    FROM newsletter_sends WHERE campaign_id = ?`).bind(id).first<{ sent: number | null; failed: number | null; skipped: number | null; remaining: number | null }>();
  const sent = counts?.sent ?? 0, failed = counts?.failed ?? 0, skipped = counts?.skipped ?? 0, remaining = counts?.remaining ?? 0;
  let status = campaign.status, finishedAt = campaign.finished_at;
  const stamp = now.toISOString();
  if (status === 'sending' && remaining === 0) {
    status = 'done';
    finishedAt = stamp;
    await db.prepare("UPDATE newsletter_campaigns SET status = 'done', active = NULL, sent = ?, failed = ?, finished_at = ?, updated_at = ? WHERE id = ?").bind(sent, failed, stamp, stamp, id).run();
  } else {
    await db.prepare('UPDATE newsletter_campaigns SET sent = ?, failed = ?, updated_at = ? WHERE id = ?').bind(sent, failed, stamp, id).run();
  }
  return { id, subject: campaign.subject, audience: campaign.audience, status, intended: campaign.intended, sent, failed, remaining, skipped, lastError: campaign.last_error, createdAt: campaign.created_at, finishedAt };
}

// The campaign that is sending or paused, if any.
export async function activeCampaign(db: D1Database) {
  const row = await db.prepare('SELECT id FROM newsletter_campaigns WHERE active = 1 LIMIT 1').first<{ id: string }>();
  return row ? summarize(db, row.id) : null;
}

// The same email sent recently: a campaign with the same fingerprint, or an older send (before campaigns
// were stored) with the same subject.
export async function findDuplicate(db: D1Database, subject: string, body: string, now = new Date()): Promise<DuplicateInfo | null> {
  const since = new Date(now.getTime() - DUPLICATE_WINDOW_MINUTES * 60_000).toISOString();
  const recent = await db.prepare(`SELECT id, created_at, sent FROM newsletter_campaigns
    WHERE fingerprint = ? AND created_at >= ? AND (sent > 0 OR active = 1) ORDER BY created_at DESC LIMIT 1`)
    .bind(await fingerprintOf(subject, body), since).first<{ id: string; created_at: string; sent: number }>();
  if (recent) return { id: recent.id, createdAt: recent.created_at, sent: recent.sent };
  const legacy = await db.prepare(`SELECT campaign_id AS id, MIN(sent_at) AS created_at, COUNT(*) AS sent FROM newsletter_sends
    WHERE subject = ? AND status = 'sent' AND sent_at >= ? AND campaign_id NOT IN (SELECT id FROM newsletter_campaigns)
    GROUP BY campaign_id ORDER BY created_at DESC LIMIT 1`).bind(subject, since).first<{ id: string; created_at: string; sent: number }>();
  return legacy ? { id: legacy.id, createdAt: legacy.created_at, sent: legacy.sent } : null;
}

function berlinTime(value: string) {
  return new Date(value).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' });
}

// What the confirmation dialog shows: the live recipient count, a recent duplicate and a running campaign.
export async function previewCampaign(db: D1Database, subject: string, body: string, now = new Date(), visit: VisitRange | null = null) {
  return { recipients: visit ? (await visitedRecipients(db, visit)).length : await countConfirmed(db), duplicate: await findDuplicate(db, subject, body, now), active: await activeCampaign(db) };
}

export async function startCampaign(db: D1Database, subject: string, body: string, override = false, now = new Date(), visit: VisitRange | null = null) {
  if (!subject || !body) throw new BookingError(400, 'INVALID_REQUEST', 'Bitte Betreff und Text angeben.');
  const running = await activeCampaign(db);
  if (running) throw new BookingError(409, 'CAMPAIGN_ACTIVE', 'Es läuft bereits eine Aussendung. Bitte zuerst fortsetzen oder abbrechen.', { campaign: running });
  const duplicate = await findDuplicate(db, subject, body, now);
  if (duplicate && !override) {
    throw new BookingError(409, 'DUPLICATE_CAMPAIGN', `Diese E-Mail wurde am ${berlinTime(duplicate.createdAt)} bereits an ${duplicate.sent} Abonnenten gesendet.`, { duplicate });
  }
  const visited = visit ? await visitedRecipients(db, visit) : null;
  if (visited && !visited.length) throw new BookingError(400, 'NO_RECIPIENTS', 'In diesem Zeitraum gibt es keine passenden Gäste (oder alle wurden schon angefragt).');
  if (!visited && !(await countConfirmed(db))) throw new BookingError(400, 'NO_RECIPIENTS', 'Es gibt noch keine bestätigten Abonnenten.');
  const id = newCampaignId(), stamp = now.toISOString();
  // One transaction: the campaign, its recipient snapshot and the planned count.
  try {
    await db.batch([
      db.prepare(`INSERT INTO newsletter_campaigns (id, subject, body, fingerprint, audience, visit_from, visit_to, status, active, intended, sent, failed, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'sending', 1, 0, 0, 0, ?, ?)`).bind(id, subject, body, await fingerprintOf(subject, body), visit ? 'visited' : 'all', visit?.from ?? null, visit?.to ?? null, stamp, stamp),
      visited ? db.prepare(`INSERT INTO newsletter_sends (campaign_id, email, sent_at, subject, status, attempts)
        SELECT ?, value, ?, ?, 'queued', 0 FROM json_each(?)`).bind(id, stamp, subject, JSON.stringify(visited))
      : db.prepare(`INSERT INTO newsletter_sends (campaign_id, email, sent_at, subject, status, attempts)
        SELECT ?, email, ?, ?, 'queued', 0 FROM newsletter_subscribers WHERE status = 'subscribed'`).bind(id, stamp, subject),
      db.prepare('UPDATE newsletter_campaigns SET intended = (SELECT COUNT(*) FROM newsletter_sends WHERE campaign_id = ?) WHERE id = ?').bind(id, id),
    ]);
  } catch (error) {
    // Two clicks at the same moment: the UNIQUE `active` column lets only one of them through.
    if (/UNIQUE/i.test(errorText(error))) throw new BookingError(409, 'CAMPAIGN_ACTIVE', 'Es läuft bereits eine Aussendung.');
    throw error;
  }
  return summarize(db, id, now);
}

// Sends the next batch. Returns the campaign totals and how many rows this call handled.
export async function continueCampaign(db: D1Database, env: CampaignEnv, id: string, now = new Date()) {
  const campaign = await getCampaign(db, id);
  if (!campaign) throw new BookingError(404, 'CAMPAIGN_NOT_FOUND', 'Aussendung nicht gefunden.');
  if (campaign.status === 'done' || campaign.status === 'cancelled') return { ...(await summarize(db, id, now)), processed: 0 };
  const stamp = now.toISOString();
  if (campaign.status === 'paused') {
    await db.prepare("UPDATE newsletter_campaigns SET status = 'sending', last_error = NULL, updated_at = ? WHERE id = ?").bind(stamp, id).run();
  }
  // A request that died mid-batch leaves rows in 'sending'; after a few minutes they are tried again.
  await db.prepare("UPDATE newsletter_sends SET status = 'retry' WHERE campaign_id = ? AND status = 'sending' AND sent_at < ?")
    .bind(id, new Date(now.getTime() - STALE_CLAIM_MS).toISOString()).run();
  // Claim the next batch in one statement, so a second tab cannot pick the same people.
  const claimed = await db.prepare(`UPDATE newsletter_sends SET status = 'sending', sent_at = ?
    WHERE campaign_id = ? AND email IN (SELECT email FROM newsletter_sends WHERE campaign_id = ? AND status IN ('queued', 'retry') ORDER BY attempts, email LIMIT ?)
    RETURNING email, attempts`).bind(stamp, id, id, BATCH_SIZE).all<{ email: string; attempts: number }>();
  const mark = (email: string, status: string, attempts: number, error: string | null) =>
    db.prepare('UPDATE newsletter_sends SET status = ?, attempts = ?, error = ?, sent_at = ? WHERE campaign_id = ? AND email = ?')
      .bind(status, attempts, error, new Date().toISOString(), id, email).run();
  const visit = campaign.audience === 'visited' && campaign.visit_from && campaign.visit_to ? { from: campaign.visit_from, to: campaign.visit_to } : null;
  let limit: string | null = null, processed = 0;
  async function send(row: { email: string; attempts: number }, unsubscribeUrl: string, reason?: string) {
    try {
      await deliver(env, eventMessage(row.email, campaign!.subject, campaign!.body, unsubscribeUrl, reason));
    } catch (error) {
      const attempts = row.attempts + 1, unclear = visit !== null && mayHaveBeenSent(error);
      // A review request that was refused may be tried again; after a timeout it may have arrived, so it is not repeated.
      if (visit && !unclear) await releaseReviewRequest(db, row.email, id);
      if (isProviderLimit(error)) {
        // Not this person's fault: no attempt is counted, and the rest of the batch waits.
        limit = errorText(error);
        await mark(row.email, 'retry', row.attempts, limit);
      } else {
        await mark(row.email, unclear || attempts >= MAX_ATTEMPTS ? 'failed' : 'retry', attempts, errorText(error));
      }
      console.error(`Event email failed: ${errorText(error)}`);
      return;
    }
    await mark(row.email, 'sent', row.attempts + 1, null);
  }
  for (const row of claimed.results) {
    if (limit) { await mark(row.email, 'retry', row.attempts, limit); continue; }
    processed += 1;
    let reviewToken: string | null = null;
    if (visit) {
      const allowed = await visitorStillAllowed(db, visit, row.email);
      if (!allowed) { await mark(row.email, 'skipped', row.attempts, 'Abgemeldet oder storniert'); continue; }
      reviewToken = await claimReviewRequest(db, row.email, id, now);
      if (!reviewToken) { await mark(row.email, 'skipped', row.attempts, 'Bereits angefragt'); continue; }
      if (!allowed.subscribed) {
        await send(row, feedbackUnsubscribeUrl(reviewToken), FEEDBACK_REASON);
        continue;
      }
    }
    const subscriber = await db.prepare('SELECT status, unsubscribe_token FROM newsletter_subscribers WHERE email = ?').bind(row.email).first<{ status: string; unsubscribe_token: string | null }>();
    // Unsubscribed since the send started: not mailed.
    if (subscriber?.status !== 'subscribed') { if (visit) await releaseReviewRequest(db, row.email, id); await mark(row.email, 'skipped', row.attempts, 'Abgemeldet'); continue; }
    let token = subscriber.unsubscribe_token;
    if (!token) {
      token = randomToken();
      await db.prepare('UPDATE newsletter_subscribers SET unsubscribe_token = ? WHERE email = ?').bind(token, row.email).run();
    }
    await send(row, `${SITE_URL}/api/newsletter/unsubscribe?token=${token}`);
  }
  if (limit) {
    await db.prepare("UPDATE newsletter_campaigns SET status = 'paused', last_error = ?, updated_at = ? WHERE id = ?").bind(limit, new Date().toISOString(), id).run();
  }
  return { ...(await summarize(db, id, now)), processed };
}

// Stops a campaign: whoever has not been mailed yet is skipped.
export async function cancelCampaign(db: D1Database, id: string, now = new Date()) {
  const campaign = await getCampaign(db, id);
  if (!campaign) throw new BookingError(404, 'CAMPAIGN_NOT_FOUND', 'Aussendung nicht gefunden.');
  if (campaign.status === 'done' || campaign.status === 'cancelled') return summarize(db, id, now);
  const stamp = now.toISOString();
  await db.batch([
    db.prepare("UPDATE newsletter_sends SET status = 'skipped', error = 'Abgebrochen' WHERE campaign_id = ? AND status IN ('queued', 'retry', 'sending')").bind(id),
    db.prepare("UPDATE newsletter_campaigns SET status = 'cancelled', active = NULL, finished_at = ?, updated_at = ? WHERE id = ?").bind(stamp, stamp, id),
  ]);
  return summarize(db, id, now);
}

export type CampaignListItem = { id: string; subject: string | null; status: string; intended: number | null; sent: number; failed: number; created_at: string; finished_at: string | null; legacy: boolean };

// History for "Gesendete E-Mails": stored campaigns plus sends from before campaigns were stored.
export async function listCampaigns(db: D1Database, limit = 50): Promise<CampaignListItem[]> {
  const current = await db.prepare('SELECT id, subject, status, intended, sent, failed, created_at, finished_at FROM newsletter_campaigns ORDER BY created_at DESC LIMIT ?').bind(limit)
    .all<Omit<CampaignListItem, 'legacy'>>();
  const legacy = await db.prepare(`SELECT campaign_id AS id, MAX(subject) AS subject, COUNT(*) AS sent, MIN(sent_at) AS created_at, MAX(sent_at) AS finished_at
    FROM newsletter_sends WHERE campaign_id NOT IN (SELECT id FROM newsletter_campaigns) GROUP BY campaign_id ORDER BY MIN(sent_at) DESC LIMIT ?`).bind(limit)
    .all<{ id: string; subject: string | null; sent: number; created_at: string; finished_at: string }>();
  return [
    ...current.results.map(row => ({ ...row, legacy: false })),
    ...legacy.results.map(row => ({ ...row, status: 'done', intended: null, failed: 0, legacy: true })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
}
