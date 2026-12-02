import { env } from 'cloudflare:workers';
import { requireAdmin } from '../../../../lib/admin-auth.ts';
import { bookingResponse } from '../../../../lib/booking-http.ts';
import { parseReportQuery, sourceReport } from '../../../../lib/source-report.ts';

// Reservations by source (Facebook, Google Ads, organic, direct…). Admin key only: staff never see marketing data.
export async function GET(request: Request) {
  return bookingResponse(async () => {
    await requireAdmin(request);
    if (!env.DB) throw new Error('Missing DB');
    return sourceReport(env.DB, parseReportQuery(new URL(request.url).searchParams));
  });
}
