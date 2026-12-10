declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    ADMIN_API_KEY?: string;
    STAFF_ADMIN_KEY?: string;
    OPENAI_API_KEY?: string;
    OPENAI_MODEL?: string;
    YOUTUBE_CLIENT_ID?: string;
    YOUTUBE_CLIENT_SECRET?: string;
    SOCIAL_TOKEN_ENCRYPTION_KEY?: string;
    TIKTOK_CLIENT_KEY?: string;
    TIKTOK_CLIENT_SECRET?: string;
    // Cloudflare Email Sending (send_email binding); SMTP below is only the fallback.
    EMAIL?: SendEmail;
    SMTP_HOST?: string;
    SMTP_PORT?: string;
    SMTP_USER?: string;
    SMTP_PASSWORD?: string;
    // Local testing only: "1" logs newsletter campaign mails instead of sending them.
    NEWSLETTER_DRY_RUN?: string;
    TELEGRAM_BOT_TOKEN?: string;
    TELEGRAM_CHAT_ID?: string;
    GOOGLE_PLACES_API_KEY?: string;
    GOOGLE_PLACE_ID?: string;
  }
}
