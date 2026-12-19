import { env } from 'cloudflare:workers';
import { requireAdmin, requireTab } from '../../../../../lib/admin-auth.ts';
import { adminRateLimit } from '../../../../../lib/admin-rate-limit.ts';
import { bookingResponse, readBody, requireJson } from '../../../../../lib/booking-http.ts';
import { BookingError } from '../../../../../lib/booking-policy.ts';
import { feedbackLog, getAutoSend, setAutoSend } from '../../../../../lib/feedback-mail.ts';

// GET: the switch "Feedback-E-Mails automatisch senden" and the log of the automatic emails.
export async function GET(request: Request) {
  return bookingResponse(async () => {
    await requireTab(request, 'newsletter');
    if (!env.DB) throw new Error('Missing DB');
    return { autoSend: await getAutoSend(env.DB), log: await feedbackLog(env.DB) };
  });
}

// POST { autoSend: boolean }: turns the daily email on or off (admin only).
export async function POST(request: Request) {
  return bookingResponse(async () => {
    await requireAdmin(request);
    requireJson(request);
    if (!env.DB) throw new Error('Missing DB');
    const body = await readBody(request, 200) as { autoSend?: unknown } | null;
    if (typeof body?.autoSend !== 'boolean') throw new BookingError(400, 'INVALID_REQUEST', 'Bitte an oder aus wählen.');
    await adminRateLimit(env.DB, request, 'publish');
    await setAutoSend(env.DB, body.autoSend);
    return { autoSend: body.autoSend };
  });
}
