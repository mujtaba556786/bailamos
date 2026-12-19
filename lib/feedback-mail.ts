import { addDays, berlinDate, localParts } from './booking-policy.ts';
import { mailFailureReason } from './mail-error.ts';
import type { MailMessage } from './mail.ts';
import { deliver, type CampaignEnv } from './newsletter-send.ts';
import { button, esc, layout } from './reservation-mail.ts';
import { VISIT_STATUS_SQL, claimReviewRequest, feedbackUnsubscribeUrl, mayHaveBeenSent, releaseReviewRequest } from './review-requests.ts';

// Automatic feedback email: every day at 10:00 (Berlin) to guests who visited yesterday and ticked the checkbox.
// Started by the Cloudflare Cron Trigger (worker/index.ts, wrangler.production.jsonc).
export const SEND_HOUR = '10';
// Well above a full day; keeps one run below Cloudflare's limit of calls per run.
export const MAX_PER_RUN = 150;
const REVIEW_URL = 'https://search.google.com/local/writereview?placeid=ChIJp3hMn8DHqEcRBqL-n8mRK4c';
const SIGNATURE = '03381 2181443 · bailamos-waldcafe.de';

export type FeedbackLogRow = { id: number; created_at: string; result: string; detail: string | null; reservation_id: string; short_code: string | null; customer_name: string | null; date: string | null };

export async function getAutoSend(db: D1Database) {
  const row = await db.prepare("SELECT auto_send FROM feedback_settings WHERE id = 'primary'").first<{ auto_send: number }>();
  return row?.auto_send === 1;
}

export async function setAutoSend(db: D1Database, on: boolean, now = new Date()) {
  await db.prepare(`INSERT INTO feedback_settings (id, auto_send, updated_at) VALUES ('primary', ?, ?)
    ON CONFLICT(id) DO UPDATE SET auto_send = excluded.auto_send, updated_at = excluded.updated_at`).bind(on ? 1 : 0, now.toISOString()).run();
}

export async function feedbackLog(db: D1Database, limit = 200) {
  const rows = await db.prepare(`SELECT l.id, l.created_at, l.result, l.detail, l.reservation_id, r.short_code, r.customer_name, r.date
    FROM feedback_log l LEFT JOIN reservations r ON r.id = l.reservation_id ORDER BY l.id DESC LIMIT ?`).bind(limit).all<FeedbackLogRow>();
  return rows.results;
}

export function feedbackMessage(guest: { email: string; name: string; locale: string | null }, unsubscribeUrl: string): MailMessage {
  const en = guest.locale === 'en', name = guest.name.replace(/\s+/g, ' ').trim();
  const copy = en ? {
    subject: 'Thank you for visiting Bailamos! 🌮',
    intro: [`Hello ${name},`, 'thank you for being our guest yesterday! We hope you enjoyed your meal.', 'Your opinion helps us a lot – as a new restaurant – and other guests too:'],
    google: 'Review us on Google (30 seconds):', googleButton: '⭐ Review us on Google', googleNote: 'Takes only 30 seconds',
    reply: '💬 Rather tell us directly? Just reply to this email – we read every message.',
    bye: 'See you soon at Bailamos Waldcafé!', team: `Your Bailamos team · ${SIGNATURE}`,
    reason: 'You are receiving this email because you agreed to it when you made your reservation.', unsubscribe: 'Unsubscribe',
  } : {
    subject: 'Danke für Ihren Besuch im Bailamos! 🌮',
    intro: [`Hallo ${name},`, 'vielen Dank, dass Sie gestern bei uns waren! Wir hoffen, es hat Ihnen geschmeckt.', 'Ihre Meinung hilft uns sehr – als neues Restaurant und für andere Gäste:'],
    google: 'Bewerten Sie uns auf Google (30 Sekunden):', googleButton: '⭐ Auf Google bewerten', googleNote: 'Dauert nur 30 Sekunden',
    reply: '💬 Lieber direkt? Antworten Sie einfach auf diese E-Mail – wir lesen jede Nachricht.',
    bye: 'Bis bald im Bailamos Waldcafé!', team: `Ihr Bailamos-Team · ${SIGNATURE}`,
    reason: 'Sie erhalten diese E-Mail, weil Sie bei Ihrer Reservierung zugestimmt haben.', unsubscribe: 'Abmelden',
  };
  // The plain-text version (for mail programs without HTML) needs the written-out link; the designed one has a button.
  const text = [...copy.intro, `⭐ ${copy.google}\n${REVIEW_URL}`, copy.reply, `${copy.bye}\n${copy.team}`, `${copy.reason} ${copy.unsubscribe}: ${unsubscribeUrl}`].join('\n\n');
  const p = (html: string) => `<p style="margin:0 0 14px">${html}</p>`;
  const html = layout([
    ...copy.intro.map(line => p(esc(line))),
    button(copy.googleButton, REVIEW_URL),
    `<p style="margin:0 0 20px;font-size:12px;color:#6b6f66">${esc(copy.googleNote)}</p>`,
    p(esc(copy.reply)),
    p(`${esc(copy.bye)}<br>${esc(copy.team)}`),
    `<p style="margin:24px 0 0;font-size:12px;color:#6b6f66">${esc(copy.reason)} <a href="${esc(unsubscribeUrl)}" style="color:#a52520">${esc(copy.unsubscribe)}</a></p>`,
  ].join('')).replace('<html lang="de">', `<html lang="${en ? 'en' : 'de'}">`);
  // Lets mail programs show their own "unsubscribe" button (RFC 8058).
  return { to: guest.email, subject: copy.subject, text, html, headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

// Plain German reasons for the log; anything unusual keeps the technical text, so it can be looked up.
export function failureText(error: unknown) {
  const reason = mailFailureReason(error);
  if (/E_RECIPIENT_SUPPRESSED/.test(reason)) return 'Adresse nicht erreichbar oder gesperrt';
  if (/E_(RATE|DAILY)_LIMIT_EXCEEDED/.test(reason)) return 'Versandlimit erreicht';
  if (/E_INTERNAL_SERVER_ERROR|E_EMAIL_SENDING_NOT_READY/.test(reason)) return 'E-Mail-Dienst vorübergehend gestört';
  if (/^Zeitüberschreitung/.test(reason)) return 'Keine Antwort vom E-Mail-Dienst, Versand unklar';
  return reason;
}

type Guest = { id: string; email: string; name: string; locale: string | null };
// Yesterday's guests who ticked the box and have not unsubscribed from our emails. Who was already asked is decided by the claim.
async function yesterdaysGuests(db: D1Database, now: Date) {
  const rows = await db.prepare(`SELECT r.id, r.customer_email AS email, r.customer_name AS name, r.locale
    FROM reservations r LEFT JOIN newsletter_subscribers n ON n.email = r.customer_email
    WHERE r.date = ? AND r.status IN (${VISIT_STATUS_SQL}) AND r.feedback_consent_at IS NOT NULL AND r.customer_email <> ''
      AND COALESCE(n.status, '') <> 'unsubscribed' ORDER BY r.time, r.id`).bind(addDays(berlinDate(now), -1)).all<Guest>();
  return rows.results;
}

export type FeedbackRun = { status: 'not-due' | 'off' | 'done'; sent: number; failed: number };

// The Cron Trigger fires at 08:00 and 09:00 UTC; only the one that is 10:00 in Berlin sends (summer/winter time).
export async function runDailyFeedback(db: D1Database, env: CampaignEnv, now: Date): Promise<FeedbackRun> {
  const run: FeedbackRun = { status: 'done', sent: 0, failed: 0 };
  if (localParts(now).hour !== SEND_HOUR) return { ...run, status: 'not-due' };
  if (!(await getAutoSend(db))) return { ...run, status: 'off' };
  for (const guest of await yesterdaysGuests(db, now)) {
    if (run.sent + run.failed >= MAX_PER_RUN) { console.error('Feedback emails: daily maximum reached'); break; }
    const token = await claimReviewRequest(db, guest.email, 'auto', now);
    if (!token) continue;
    // Logged before sending, so a run that dies half-way still leaves a trace.
    const entry = await db.prepare("INSERT INTO feedback_log (reservation_id, created_at, result) VALUES (?, ?, 'sending') RETURNING id").bind(guest.id, now.toISOString()).first<{ id: number }>();
    let result = 'sent', detail: string | null = null;
    try {
      await deliver(env, feedbackMessage(guest, feedbackUnsubscribeUrl(token)));
      run.sent += 1;
    } catch (error) {
      result = 'failed'; detail = failureText(error);
      run.failed += 1;
      if (!mayHaveBeenSent(error)) await releaseReviewRequest(db, guest.email, 'auto');
    }
    await db.prepare('UPDATE feedback_log SET result = ?, detail = ? WHERE id = ?').bind(result, detail, entry?.id ?? 0).run();
  }
  return run;
}
