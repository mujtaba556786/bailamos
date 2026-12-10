// Short, safe failure reasons for the admin history: SMTP step + code, no addresses or secrets.
// Run: npm run test:mail-error
import test from "node:test";
import assert from "node:assert/strict";
import { SmtpError, mailFailureReason, providerError, safeDetail } from "../lib/mail-error.ts";

test("a timeout names the SMTP step where the server went silent", () => {
  assert.equal(mailFailureReason(new SmtpError("SMTP timeout", 0, "connect")), "Zeitüberschreitung bei Verbindungsaufbau");
  assert.equal(mailFailureReason(new SmtpError("SMTP timeout", 0, "tls")), "Zeitüberschreitung bei TLS-Handshake");
  assert.equal(mailFailureReason(new SmtpError("SMTP timeout", 0, "greeting")), "Zeitüberschreitung bei Begrüßung des Mailservers");
});

test("a server refusal shows code, step and the server's own words", () => {
  const error = new SmtpError("SMTP reply 535", 535, "auth", safeDetail("Authentication credentials invalid"));
  assert.equal(error.message, "SMTP reply 535 at auth: Authentication credentials invalid");
  assert.equal(error.code, 535);
  assert.equal(mailFailureReason(error), "SMTP 535 bei Anmeldung: Authentication credentials invalid");
  assert.equal(mailFailureReason(new SmtpError("SMTP reply 554", 554, "rcpt")), "SMTP 554 bei Empfänger");
});

test("socket errors without a reply, missing config and plain errors", () => {
  assert.equal(mailFailureReason(new SmtpError("SMTP connection closed", 0, "starttls")), "Verbindung abgebrochen bei STARTTLS");
  assert.equal(mailFailureReason(new SmtpError("SMTP connection error", 0, "connect", "Network connection lost")), "Verbindung abgebrochen bei Verbindungsaufbau: Network connection lost");
  assert.equal(mailFailureReason(new SmtpError("SMTP is not configured", 0, "config")), "SMTP nicht konfiguriert (Passwort fehlt)");
  assert.equal(mailFailureReason(new SmtpError("no stage", 421)), "no stage");
  assert.equal(mailFailureReason(new Error("smtp down")), "smtp down");
  assert.equal(mailFailureReason("weird"), "Unbekannter Fehler");
  assert.equal(mailFailureReason(new Error("")), "Unbekannter Fehler");
});

test("details never carry addresses, control characters or long text", () => {
  assert.equal(safeDetail("550 5.1.1 <guest@example.com>: Recipient address rejected\nsecond line"), "550 5.1.1 <<adresse>>: Recipient address rejected");
  assert.equal(safeDetail("bad\x00\x07 chars"), "bad chars");
  assert.equal(safeDetail("x".repeat(300)).length, 100);
  assert.ok(mailFailureReason(new SmtpError("SMTP reply 550", 550, "rcpt", "y".repeat(300))).length <= 160);
});

test("Cloudflare Email Sending errors become SMTP-like codes and a short reason", () => {
  const limit = providerError(Object.assign(new Error("Daily sending quota reached"), { code: "E_DAILY_LIMIT_EXCEEDED" }));
  assert.equal(limit.code, 450);
  assert.equal(mailFailureReason(limit), "Cloudflare-Versand: E_DAILY_LIMIT_EXCEEDED Daily sending quota reached");
  assert.equal(providerError(Object.assign(new Error(""), { code: "E_EMAIL_SENDING_NOT_READY" })).code, 451);
  const refused = providerError(Object.assign(new Error("not onboarded"), { code: "E_SENDER_DOMAIN_NOT_AVAILABLE" }));
  assert.equal(refused.code, 550);
  assert.equal(mailFailureReason(refused), "Cloudflare-Versand: E_SENDER_DOMAIN_NOT_AVAILABLE not onboarded");
  assert.equal(mailFailureReason(providerError(new TypeError("bad"))), "Cloudflare-Versand: E_UNKNOWN bad");
  assert.equal(mailFailureReason(providerError(null)), "Cloudflare-Versand: E_UNKNOWN");
});
