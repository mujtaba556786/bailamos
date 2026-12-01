import { requireTab } from '../../../../lib/admin-auth.ts';
import { env } from 'cloudflare:workers';
import { bookingResponse } from '../../../../lib/booking-http.ts';
import { listCampaigns } from '../../../../lib/newsletter-send.ts';

// Lists subscribers for the admin. Tokens are never sent to the browser.
export async function GET(request: Request) {
  return bookingResponse(async () => {
    await requireTab(request, 'newsletter');
    if (!env.DB) throw new Error('Missing DB');
    const rows = await env.DB.prepare('SELECT email,name,status,consent_source,created_at,confirmed_at,updated_at FROM newsletter_subscribers ORDER BY created_at DESC LIMIT 2000').all();
    // Sends with planned / sent / failed counts, newest first, for "Gesendete E-Mails".
    return { subscribers: rows.results, campaigns: await listCampaigns(env.DB) };
  });
}
