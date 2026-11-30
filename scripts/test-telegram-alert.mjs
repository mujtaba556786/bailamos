// The Telegram alert must not contain guest name or phone. Run: npm run test:telegram-alert
import { test } from "node:test";
import assert from "node:assert/strict";
import { sendTelegramAlert } from "../lib/telegram-alert.ts";

test("the Telegram text has date, time, guests and reference, but no name or phone", async () => {
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return new Response("{}", { status: 200 }); };
  try {
    const ok = await sendTelegramAlert({ TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "1" }, { id: "9", reference: "BW-123", date: "2026-12-05", time: "19:00", guests: 4 });
    assert.equal(ok, true);
    const text = sent[0].text;
    assert.match(text, /05\.12\.2026 · 19:00 Uhr · 4 Gäste/);
    assert.match(text, /Nummer: BW-123/);
    assert.doesNotMatch(text, /Max|Mustermann|\+49|@/);
    assert.equal(sent[0].reply_markup.inline_keyboard[0][0].url, "https://bailamos-waldcafe.de/admin?reservation=9");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("without both secrets nothing is sent", async () => {
  const realFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; return new Response("{}"); };
  try {
    assert.equal(await sendTelegramAlert({ TELEGRAM_BOT_TOKEN: "t" }, { id: "1", date: "2026-12-05", time: "19:00", guests: 2 }), false);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a failed Telegram reply returns false and does not throw", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("Bad Request: chat not found", { status: 400 });
  try {
    assert.equal(await sendTelegramAlert({ TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "1" }, { id: "1", date: "2026-12-05", time: "19:00", guests: 2 }), false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a network error returns false and does not throw", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  try {
    assert.equal(await sendTelegramAlert({ TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "1" }, { id: "1", date: "2026-12-05", time: "19:00", guests: 2 }), false);
  } finally {
    globalThis.fetch = realFetch;
  }
});
