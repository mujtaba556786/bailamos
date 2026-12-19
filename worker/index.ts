// Worker entry: the website (vinext) plus the daily Cron Trigger for the feedback emails.
import handler from 'vinext/server/fetch-handler';
import { runDailyFeedback } from '../lib/feedback-mail.ts';

const worker = {
  fetch: handler.fetch,
  // The planned time, not the clock: a trigger that starts late still counts as the 10:00 run.
  async scheduled(event: ScheduledController, env: Cloudflare.Env) {
    if (!env.DB) throw new Error('Missing DB');
    const run = await runDailyFeedback(env.DB, env, new Date(event.scheduledTime));
    console.info(`Feedback emails: ${run.status}, ${run.sent} sent, ${run.failed} failed`);
  },
};

export default worker;
