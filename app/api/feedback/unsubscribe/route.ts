import { env } from 'cloudflare:workers';
import { messagePage } from '../../../../lib/newsletter.ts';
import { unsubscribeFeedback } from '../../../../lib/review-requests.ts';

// One click: opening the link unsubscribes at once. POST is the same for the "unsubscribe" button of mail programs.
async function unsubscribe(request: Request) {
  const token = new URL(request.url).searchParams.get('token') || '';
  const done = env.DB ? await unsubscribeFeedback(env.DB, token) : false;
  return messagePage(done
    ? 'Sie sind abgemeldet und erhalten keine Feedback-E-Mails mehr. / You have been unsubscribed and will not receive any more feedback emails.'
    : 'Dieser Link ist ungültig. / This link is invalid.');
}

export const GET = unsubscribe;
export const POST = unsubscribe;
