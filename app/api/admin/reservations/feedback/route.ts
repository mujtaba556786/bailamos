// Admin "Abbestellen": a guest told us they no longer want the feedback email. There is no way back on, only the
// guest can agree again (by ticking the box on a new booking). Needs a login session with the reservations tab.
import { env } from 'cloudflare:workers';
import { requireTab } from '../../../../../lib/admin-auth.ts';
import { adminRateLimit } from '../../../../../lib/admin-rate-limit.ts';
import { bookingResponse, readBody, requireJson } from '../../../../../lib/booking-http.ts';
import { BookingError } from '../../../../../lib/booking-policy.ts';
import { withdrawFeedbackConsent } from '../../../../../lib/review-requests.ts';

// { id }
export async function POST(request: Request) {
  return bookingResponse(async () => {
    await requireTab(request, 'reservations');
    if (!env.DB) throw new Error('Missing DB');
    requireJson(request);
    await adminRateLimit(env.DB, request, 'publish');
    const body = await readBody(request, 1000);
    if (typeof body?.id !== 'string' || !body.id || body.id.length > 100) throw new BookingError(400, 'INVALID_ID', 'Ungültige Reservierung.');
    return { withdrawn: await withdrawFeedbackConsent(env.DB, body.id) };
  });
}
