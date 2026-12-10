// SMTP errors carry the reply code and the step of the conversation where it failed,
// so the admin history can say *why* a mail failed instead of only "E-Mail fehlgeschlagen".
// No secrets or recipient addresses ever go into these texts.
export type SmtpStage = 'provider' | 'config' | 'connect' | 'greeting' | 'ehlo' | 'starttls' | 'tls' | 'auth' | 'mail-from' | 'rcpt' | 'data' | 'quit';

export class SmtpError extends Error {
  readonly code: number;
  readonly stage: SmtpStage | undefined;
  readonly detail: string;
  // code 0 = no SMTP reply (timeout, socket closed or refused).
  constructor(message: string, code: number, stage?: SmtpStage, detail = '') {
    super(stage ? `${message} at ${stage}${detail ? `: ${detail}` : ''}` : message);
    this.name = 'SmtpError';
    this.code = code;
    this.stage = stage;
    this.detail = detail;
  }
}

// First line of a server reply (or socket error), without e-mail addresses, at most 100 characters.
export function safeDetail(text: string) {
  return text.split('\n')[0].replace(/[^\s<>@]+@[^\s<>@]+/g, '<adresse>').replace(/[^\x20-\x7e -ɏ]/g, '').trim().slice(0, 100);
}

const STAGE_LABEL: Record<SmtpStage, string> = {
  provider: 'Cloudflare-Versand',
  config: 'Konfiguration',
  connect: 'Verbindungsaufbau',
  greeting: 'Begrüßung des Mailservers',
  ehlo: 'EHLO',
  starttls: 'STARTTLS',
  tls: 'TLS-Handshake',
  auth: 'Anmeldung',
  'mail-from': 'Absender',
  rcpt: 'Empfänger',
  data: 'Nachricht',
  quit: 'Abmelden',
};

// Cloudflare Email Sending error codes (E_...) as SMTP-like reply codes, so callers keep one logic:
// 4xx = temporary (limit, not ready, outage: retry later), 5xx = permanent refusal.
const TEMPORARY = new Set(['E_RATE_LIMIT_EXCEEDED', 'E_DAILY_LIMIT_EXCEEDED', 'E_INTERNAL_SERVER_ERROR', 'E_EMAIL_SENDING_NOT_READY']);
export function providerError(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  const name = typeof code === 'string' && /^E_[A-Z_]+$/.test(code) ? code : 'E_UNKNOWN';
  const reply = TEMPORARY.has(name) ? (name.includes('LIMIT') ? 450 : 451) : 550;
  return new SmtpError(`Provider reply ${reply}`, reply, 'provider', safeDetail(`${name}${error instanceof Error && error.message ? ` ${error.message}` : ''}`));
}

// Short German reason for the admin history, e.g. "Zeitüberschreitung bei TLS-Handshake" or "SMTP 535 bei Anmeldung: …".
export function mailFailureReason(error: unknown) {
  if (error instanceof SmtpError && error.stage) {
    const where = STAGE_LABEL[error.stage];
    if (error.stage === 'config') return 'SMTP nicht konfiguriert (Passwort fehlt)';
    if (/timeout/i.test(error.message)) return `Zeitüberschreitung bei ${where}`;
    if (error.stage === 'provider') return `${where}: ${error.detail || error.message}`.slice(0, 160);
    const head = error.code ? `SMTP ${error.code} bei ${where}` : `Verbindung abgebrochen bei ${where}`;
    return (error.detail ? `${head}: ${error.detail}` : head).slice(0, 160);
  }
  return safeDetail(error instanceof Error ? error.message : 'Unbekannter Fehler') || 'Unbekannter Fehler';
}
