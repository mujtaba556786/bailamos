// Storage limit for reservation data, run by hand from the admin (owner key only).
// GET counts bookings older than 3 months that still hold personal data; POST clears them.
import { env } from 'cloudflare:workers';
import { requireAdmin } from '../../../../lib/admin-auth.ts';
import { bookingResponse } from '../../../../lib/booking-http.ts';
import { anonymiseExpiredReservations } from '../../../../lib/reservation-retention.ts';
import { clearOldVisitRecipients } from '../../../../lib/review-requests.ts';

export async function GET(request: Request) {
  return bookingResponse(async () => {
    await requireAdmin(request);
    if (!env.DB) throw new Error('Missing DB');
    return anonymiseExpiredReservations(env.DB, { dryRun: true });
  });
}

export async function POST(request: Request) {
  return bookingResponse(async () => {
    await requireAdmin(request);
    if (!env.DB) throw new Error('Missing DB');
    const result = await anonymiseExpiredReservations(env.DB);
    await clearOldVisitRecipients(env.DB, result.cutoff);
    return result;
  });
}
