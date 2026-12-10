// sendMail via the Cloudflare Email Sending binding (fake binding, nothing is sent) and the SMTP fallback guard.
// Run: npm run test:mail-send
import test from "node:test";
import assert from "node:assert/strict";
import { sendMail, SmtpError, mailFailureReason } from "../lib/mail.ts";

const fakeBinding = (fail) => { const calls = []; return { calls, async send(message) { calls.push(message); if (fail) throw fail; return { messageId: "m-1" }; } }; };

test("with the EMAIL binding the mail goes through Cloudflare, from info@ with reply-to info@", async () => {
  const EMAIL = fakeBinding();
  await sendMail({ EMAIL }, { to: "guest@example.com", subject: "Hallo\r\nBcc: x@y.z", text: "Text", html: "<p>Text</p>" });
  assert.equal(EMAIL.calls.length, 1);
  assert.deepEqual(EMAIL.calls[0], { from: { email: "info@bailamos-waldcafe.de", name: "Bailamos Waldcafé" }, to: "guest@example.com", replyTo: "info@bailamos-waldcafe.de", subject: "Hallo Bcc: x@y.z", text: "Text", html: "<p>Text</p>" });
  await sendMail({ EMAIL }, { to: "guest@example.com", subject: "Nur Text", text: "Text" });
  assert.equal("html" in EMAIL.calls[1], false);
});

test("a Cloudflare error becomes an SmtpError with a code the newsletter limit logic understands", async () => {
  const EMAIL = fakeBinding(Object.assign(new Error("Sending rate reached"), { code: "E_RATE_LIMIT_EXCEEDED" }));
  await assert.rejects(sendMail({ EMAIL }, { to: "guest@example.com", subject: "s", text: "t" }), (error) => {
    assert.ok(error instanceof SmtpError);
    assert.equal(error.code, 450);
    assert.equal(mailFailureReason(error), "Cloudflare-Versand: E_RATE_LIMIT_EXCEEDED Sending rate reached");
    return true;
  });
});

test("header injection in the recipient is refused before anything is sent", async () => {
  const EMAIL = fakeBinding();
  await assert.rejects(sendMail({ EMAIL }, { to: "a@b.de>\r\nBcc: c@d.de", subject: "s", text: "t" }), /Invalid recipient/);
  assert.equal(EMAIL.calls.length, 0);
});

test("without the binding and without an SMTP password it says SMTP is not configured", async () => {
  await assert.rejects(sendMail({}, { to: "guest@example.com", subject: "s", text: "t" }), (error) => mailFailureReason(error) === "SMTP nicht konfiguriert (Passwort fehlt)");
});
