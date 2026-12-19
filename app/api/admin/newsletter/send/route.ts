import { requireAdmin, requireTab } from '../../../../../lib/admin-auth.ts';
import { env } from 'cloudflare:workers';
import { bookingResponse, readBody } from '../../../../../lib/booking-http.ts';
import { BookingError } from '../../../../../lib/booking-policy.ts';
import { adminRateLimit } from '../../../../../lib/admin-rate-limit.ts';
import {
  activeCampaign, cancelCampaign, cleanBody, cleanSubject, continueCampaign, countConfirmed, dryRunActive,
  previewCampaign, sendEventTest, startCampaign, type CampaignEnv,
} from '../../../../../lib/newsletter-send.ts';
import { parseVisitRange, visitedRecipients, type VisitRange } from '../../../../../lib/review-requests.ts';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CAMPAIGN_ID = /^EV-[a-f0-9]{16}$/;
const RESTAURANT_INBOX = 'info@bailamos-waldcafe.de';

function database() {
  if (!env.DB) throw new Error('Missing DB');
  return env.DB as D1Database;
}

function campaignIdOf(body: Record<string, unknown> | null) {
  const id = typeof body?.campaignId === 'string' ? body.campaignId : '';
  if (!CAMPAIGN_ID.test(id)) throw new BookingError(400, 'INVALID_CAMPAIGN', 'Ungültige Aussendung.');
  return id;
}

// Recipients: without `audience` all confirmed subscribers; 'visited' needs a date range.
function visitOf(audience: unknown, from: unknown, to: unknown): VisitRange | null {
  if (audience === undefined || audience === null || audience === 'all') return null;
  if (audience !== 'visited') throw new BookingError(400, 'INVALID_AUDIENCE', 'Unbekannte Empfängergruppe.');
  return parseVisitRange(from, to);
}

// GET: live recipient count, a campaign that is still sending or paused, and whether dry-run mode is on.
// With ?audience=visited&from=…&to=… only the number of guests that choice would reach.
export async function GET(request: Request) {
  return bookingResponse(async () => {
    await requireTab(request, 'newsletter');
    const db = database(), query = new URL(request.url).searchParams;
    const visit = visitOf(query.get('audience'), query.get('from'), query.get('to'));
    if (visit) return { visited: (await visitedRecipients(db, visit)).length };
    return { confirmed: await countConfirmed(db), active: await activeCampaign(db), dryRun: dryRunActive(env as CampaignEnv) };
  });
}

// POST modes:
//   test     { to, subject, body }            one test email (info@ or a confirmed subscriber)
//   preview  { subject, body, audience?, from?, to? }                live count + recent duplicate, no side effects       (admin only)
//   start    { subject, body, override?, audience?, from?, to? }     creates the campaign and its recipient snapshot      (admin only)
//   continue { campaignId }                   sends the next batch                                 (admin only)
//   cancel   { campaignId }                   stops a running or paused campaign                   (admin only)
export async function POST(request: Request) {
  return bookingResponse(async () => {
    const b = await readBody(request) as Record<string, unknown> | null;
    const mode = b?.mode;
    if (mode === 'test') {
      await requireTab(request, 'newsletter');
      const db = database();
      await adminRateLimit(db, request, 'testmail');
      const subject = cleanSubject(b?.subject), body = cleanBody(b?.body);
      if (!subject || !body) throw new BookingError(400, 'INVALID_REQUEST', 'Bitte Betreff und Text angeben.');
      const to = typeof b?.to === 'string' ? b.to.trim().toLowerCase() : '';
      if (!EMAIL_PATTERN.test(to)) throw new BookingError(400, 'INVALID_EMAIL', 'Bitte eine gültige Test-Adresse angeben.');
      // Tests go only to the restaurant inbox or to someone who has confirmed the newsletter,
      // so this form cannot be used to write to anyone else.
      const allowed = to === RESTAURANT_INBOX || await db.prepare("SELECT 1 FROM newsletter_subscribers WHERE email = ? AND status = 'subscribed'").bind(to).first();
      if (!allowed) throw new BookingError(403, 'TEST_NOT_ALLOWED', 'Testmails gehen nur an info@bailamos-waldcafe.de oder an bestätigte Abonnenten.');
      await sendEventTest(env, to, subject, body);
      return { ok: true };
    }
    if (mode === 'preview' || mode === 'start' || mode === 'continue' || mode === 'cancel') {
      await requireAdmin(request);
      const db = database();
      if (mode === 'continue') return { ok: true, campaign: await continueCampaign(db, env as CampaignEnv, campaignIdOf(b)) };
      if (mode === 'cancel') return { ok: true, campaign: await cancelCampaign(db, campaignIdOf(b)) };
      const subject = cleanSubject(b?.subject), body = cleanBody(b?.body);
      if (!subject || !body) throw new BookingError(400, 'INVALID_REQUEST', 'Bitte Betreff und Text angeben.');
      const visit = visitOf(b?.audience, b?.from, b?.to);
      if (mode === 'preview') return { ok: true, ...(await previewCampaign(db, subject, body, new Date(), visit)) };
      await adminRateLimit(db, request, 'newsletter');
      return { ok: true, campaign: await startCampaign(db, subject, body, b?.override === true, new Date(), visit) };
    }
    throw new BookingError(400, 'INVALID_MODE', 'Unbekannter Versandmodus.');
  });
}
