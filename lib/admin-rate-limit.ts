// Limits how often an action (admin publish/upload, public online booking) may run per visitor per hour.
// Like the login limiter, it fails open: if the table is missing, the action still works.
import { BookingError } from "./booking-policy.ts";
import { digest } from "./booking-service.ts";

// booking: each new online booking sends emails and a Telegram alert, so a script must not be able to flood them.
// lookup: checks of a personal booking link (id + token) per visitor; cancel: cancellations, which send an email.
// newsletter: starting a send to all subscribers; testmail: single test emails from the E-Mail tab.
// resend: "Erneut senden" for a booking mail (one SMTP session per click).
// upload: signed-in admins only (a menu import uploads 150+ photos at once); login: attempts per visitor (wrong keys are limited separately).
export const ADMIN_LIMITS = { upload: 300, publish: 120, booking: 8, lookup: 30, cancel: 20, newsletter: 10, testmail: 20, resend: 30, login: 20 } as const;
export type AdminAction = keyof typeof ADMIN_LIMITS;
const HOUR = 3600;

export async function adminRateLimit(db: D1Database | undefined, request: Request, action: AdminAction, now = Date.now()) {
  if (!db) return;
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const key = `${action}:${await digest(`${action}:${ip}`)}`;
  const window = Math.floor(now / 1000 / HOUR);
  let count = 0;
  try {
    await db.prepare("DELETE FROM admin_rate_limits WHERE window < ?").bind(window - 2).run();
    const row = await db.prepare(`INSERT INTO admin_rate_limits (key, window, count) VALUES (?, ?, 1)
      ON CONFLICT(key, window) DO UPDATE SET count = count + 1 RETURNING count`).bind(key, window).first<{ count: number }>();
    count = row?.count ?? 0;
  } catch {
    console.error("Admin rate limiter unavailable");
    return;
  }
  if (count > ADMIN_LIMITS[action]) {
    const messages: Record<AdminAction, string> = {
      upload: "Zu viele Uploads in kurzer Zeit. Bitte in einer Stunde erneut versuchen.",
      login: "Zu viele Anmeldeversuche. Bitte in einer Stunde erneut versuchen.",
      publish: "Zu viele Veröffentlichungen in kurzer Zeit. Bitte später erneut versuchen.",
      booking: "Zu viele Reservierungen in kurzer Zeit. Bitte rufen Sie uns an. / Too many reservations in a short time. Please call us.",
      lookup: "Zu viele Abfragen in kurzer Zeit. Bitte in einer Stunde erneut versuchen. / Too many lookups in a short time. Please try again in an hour.",
      cancel: "Zu viele Stornierungen in kurzer Zeit. Bitte rufen Sie uns an. / Too many cancellations in a short time. Please call us.",
      newsletter: "Zu viele Aussendungen in kurzer Zeit. Bitte in einer Stunde erneut versuchen.",
      testmail: "Zu viele Testmails in kurzer Zeit. Bitte in einer Stunde erneut versuchen.",
      resend: "Zu viele Sendeversuche in kurzer Zeit. Bitte in einer Stunde erneut versuchen.",
    };
    throw new BookingError(429, "TOO_MANY_REQUESTS", messages[action]);
  }
}
