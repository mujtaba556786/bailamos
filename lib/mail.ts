import { connect } from 'cloudflare:sockets';
import { SmtpError, providerError, safeDetail, type SmtpStage } from './mail-error.ts';
export { SmtpError, mailFailureReason } from './mail-error.ts';
// EMAIL = Cloudflare Email Sending binding (preferred). The SMTP settings are the fallback when it is not bound.
export type MailEnv = { EMAIL?: SendEmail; SMTP_HOST?: string; SMTP_PORT?: string; SMTP_USER?: string; SMTP_PASSWORD?: string };
export type MailMessage = { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> };
const TIMEOUT_MS = 15000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
// Header values are one line: a CR or LF would end the header and let the rest be read as new headers.
function oneLine(value: string) {
  return value.replace(/[\r\n]+/g, ' ');
}
function base64(value: string) {
  let binary = '';
  for (const byte of encoder.encode(value)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function encodedWord(value: string) {
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${base64(value)}?=`;
}
export function buildMessage(from: { name: string; address: string }, message: MailMessage, now = new Date(), messageId = crypto.randomUUID()) {
  const boundary = `bailamos-${crypto.randomUUID()}`;
  const headers = [
    `From: ${encodedWord(oneLine(from.name))} <${oneLine(from.address)}>`,
    `To: <${oneLine(message.to)}>`,
    `Subject: ${encodedWord(oneLine(message.subject))}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: <${messageId}@${from.address.split('@')[1]}>`,
    'MIME-Version: 1.0',
    ...Object.entries(message.headers ?? {}).map(([name, value]) => `${oneLine(name)}: ${oneLine(value)}`),
  ];
  const part = (type: string, content: string) => `Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64(content).replace(/.{1,76}/g, line => `${line}\r\n`)}`;
  if (!message.html) return `${[...headers, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64'].join('\r\n')}\r\n\r\n${base64(message.text).replace(/.{1,76}/g, line => `${line}\r\n`)}`;
  return `${[...headers, `Content-Type: multipart/alternative; boundary="${boundary}"`].join('\r\n')}\r\n\r\n--${boundary}\r\n${part('text/plain', message.text)}\r\n--${boundary}\r\n${part('text/html', message.html)}\r\n--${boundary}--\r\n`;
}
class SmtpSession {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private buffer = '';
  private socket: ReturnType<typeof connect>;
  stage: SmtpStage = 'connect';
  constructor(socket: ReturnType<typeof connect>) {
    this.socket = socket;
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
  }
  detach() {
    this.reader.releaseLock();
    this.writer.releaseLock();
  }
  upgrade(socket: ReturnType<typeof connect>) {
    this.socket = socket;
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
    this.buffer = '';
  }
  private async readLine() {
    while (!this.buffer.includes('\n')) {
      const { value, done } = await this.reader.read();
      if (done) throw new SmtpError('SMTP connection closed', 0, this.stage);
      this.buffer += decoder.decode(value, { stream: true });
    }
    const index = this.buffer.indexOf('\n');
    const line = this.buffer.slice(0, index).replace(/\r$/, '');
    this.buffer = this.buffer.slice(index + 1);
    return line;
  }
  async reply(expected: number[]) {
    let line = await this.readLine();
    let text = line;
    while (/^\d{3}-/.test(line)) { line = await this.readLine(); text += `\n${line}`; }
    const code = Number(line.slice(0, 3));
    if (!expected.includes(code)) throw new SmtpError(`SMTP reply ${code}`, code, this.stage, safeDetail(line.slice(4)));
    return text;
  }
  async send(data: string, expected: number[], stage: SmtpStage) {
    this.stage = stage;
    await this.writer.write(encoder.encode(data));
    return this.reply(expected);
  }
  close() { this.socket.close().catch(() => {}); }
}
const SENDER = { email: 'info@bailamos-waldcafe.de', name: 'Bailamos Waldcafé' };
// Since 8 Dec 2026 IONOS drops every TCP connection from Cloudflare's network (port 587 and 465), so mail
// goes through Cloudflare Email Sending. Replies still go to the IONOS mailbox (replyTo).
async function sendViaCloudflare(binding: SendEmail, message: MailMessage) {
  if (/[\r\n<>]/.test(message.to)) throw new Error('Invalid recipient');
  try {
    await binding.send({ from: SENDER, to: message.to, replyTo: SENDER.email, subject: oneLine(message.subject), text: message.text, ...(message.html ? { html: message.html } : {}), ...(message.headers ? { headers: message.headers } : {}) });
  } catch (error) {
    throw providerError(error);
  }
}
export async function sendMail(env: MailEnv, message: MailMessage) {
  if (env.EMAIL) return sendViaCloudflare(env.EMAIL, message);
  // Host and mailbox are not secret; only the password is set as a Cloudflare secret.
  const host = env.SMTP_HOST || 'smtp.ionos.de', user = env.SMTP_USER || 'info@bailamos-waldcafe.de', password = env.SMTP_PASSWORD;
  const port = Number(env.SMTP_PORT || 587);
  if (!password) throw new SmtpError('SMTP is not configured', 0, 'config');
  if (/[\r\n<>]/.test(message.to)) throw new Error('Invalid recipient');
  let session: SmtpSession | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let accepted = false;
  const work = async () => {
    // Port 465 = implicit TLS (TLS from the first byte); 587 = plain connect, then STARTTLS.
    const implicitTls = port === 465;
    const socket = connect({ hostname: host, port }, { secureTransport: implicitTls ? 'on' : 'starttls', allowHalfOpen: false });
    session = new SmtpSession(socket);
    try {
      // Separates "port blocked / host unreachable / TLS handshake" (connect) from "server silent" (greeting).
      await socket.opened;
      session.stage = 'greeting';
      await session.reply([220]);
      await session.send('EHLO bailamos-waldcafe.de\r\n', [250], 'ehlo');
      if (!implicitTls) {
        await session.send('STARTTLS\r\n', [220], 'starttls');
        session.stage = 'tls';
        session.detach();
        session.upgrade(socket.startTls());
        await session.send('EHLO bailamos-waldcafe.de\r\n', [250], 'tls');
      }
      await session.send('AUTH LOGIN\r\n', [334], 'auth');
      await session.send(`${base64(user)}\r\n`, [334], 'auth');
      await session.send(`${base64(password)}\r\n`, [235], 'auth');
      await session.send(`MAIL FROM:<${user}>\r\n`, [250], 'mail-from');
      await session.send(`RCPT TO:<${message.to}>\r\n`, [250, 251], 'rcpt');
      await session.send('DATA\r\n', [354], 'data');
      const data = buildMessage({ name: 'Bailamos Waldcafé', address: user }, message).replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
      await session.send(`${data}\r\n.\r\n`, [250], 'data');
      // The server has taken the mail: a failing QUIT must not mark it as failed.
      accepted = true;
      await session.send('QUIT\r\n', [221], 'quit').catch(() => {});
    } catch (error) {
      if (error instanceof SmtpError) throw error;
      // Socket errors (refused, reset, TLS failure) come without an SMTP code.
      throw new SmtpError('SMTP connection error', 0, session?.stage, safeDetail(error instanceof Error ? error.message : String(error)));
    } finally {
      session.close();
    }
  };
  try {
    await Promise.race([
      work(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new SmtpError('SMTP timeout', 0, session?.stage ?? 'connect')), TIMEOUT_MS); }),
    ]);
  } catch (error) {
    if (!accepted) throw error;
  } finally {
    // On a timeout the SMTP conversation is still waiting; close the socket so it is not left open.
    clearTimeout(timer);
    session?.close();
  }
}
