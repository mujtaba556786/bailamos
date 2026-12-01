// Records every mail instead of sending it. Set globalThis.__mailFail = true to simulate an SMTP failure.
export async function sendMail(_env, message) {
  if (globalThis.__mailFail) throw new Error("smtp down");
  // Optional: return an Error for a given message to fail just that one (e.g. an SMTP 450 limit).
  const failure = typeof globalThis.__mailFailWhen === "function" ? globalThis.__mailFailWhen(message) : null;
  if (failure) throw failure;
  (globalThis.__mails ||= []).push(message);
}
