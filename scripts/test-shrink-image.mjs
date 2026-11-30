// Photo shrinking before admin uploads: size maths and when the original is kept. Run: npm run test:shrink-image
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_EDGE, canShrink, fitWithin, keepOriginal, shrinkImage } from "../lib/shrink-image.ts";

test("only JPG, PNG and WebP are shrunk", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp"]) assert.equal(canShrink(type), true);
  for (const type of ["image/avif", "video/mp4", "video/webm", "image/svg+xml", ""]) assert.equal(canShrink(type), false);
});

test("long side is capped at 1600 px, aspect ratio kept, never upscaled", () => {
  assert.equal(MAX_EDGE, 1600);
  assert.deepEqual(fitWithin(4000, 3000), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin(3000, 4000), { width: 1200, height: 1600 });
  assert.deepEqual(fitWithin(1200, 800), { width: 1200, height: 800 });
  assert.deepEqual(fitWithin(10000, 10), { width: 1600, height: 2 });
  assert.deepEqual(fitWithin(800, 600, 400), { width: 400, height: 300 });
});

test("original is kept when shrinking does not help", () => {
  assert.equal(keepOriginal({ size: 100, type: "image/png" }, null, true), true);
  assert.equal(keepOriginal({ size: 100, type: "image/png" }, { size: 500 }, true), false); // resized: always use it
  assert.equal(keepOriginal({ size: 100, type: "image/jpeg" }, { size: 95 }, false), true); // under 10 % gain
  assert.equal(keepOriginal({ size: 100, type: "image/jpeg" }, { size: 80 }, false), false);
  assert.equal(keepOriginal({ size: 100, type: "image/webp" }, { size: 99 }, false), false);
  assert.equal(keepOriginal({ size: 100, type: "image/webp" }, { size: 100 }, false), true);
});

test("outside the browser, files pass through unchanged", async () => {
  const video = new Blob(["x"], { type: "video/mp4" });
  assert.equal(await shrinkImage(video), video);
  const photo = new Blob(["x"], { type: "image/jpeg" });
  assert.equal(await shrinkImage(photo), photo); // no createImageBitmap / document in Node
});

// A tiny fake of the browser canvas API, enough to drive shrinkImage end to end.
function fakeBrowser({ width = 4000, height = 3000, context = true, outType = "image/webp", outSize = 200, decodeFails = false } = {}) {
  const drawn = [];
  globalThis.createImageBitmap = async () => { if (decodeFails) throw new Error("bad image"); return { width, height, close() {} }; };
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => (context ? { drawImage: (...args) => drawn.push(args) } : null), toBlob: (done) => done(new Blob([new Uint8Array(outSize)], { type: outType })) }) };
  return drawn;
}
function resetBrowser() { delete globalThis.createImageBitmap; delete globalThis.document; }

test("a large photo becomes a 1600 px WebP", async (t) => {
  t.after(resetBrowser);
  const drawn = fakeBrowser();
  const result = await shrinkImage(new Blob([new Uint8Array(3_000_000)], { type: "image/png" }));
  assert.equal(result.type, "image/webp");
  assert.equal(result.size, 200);
  assert.deepEqual(drawn[0].slice(1), [0, 0, 1600, 1200]);
});

test("falls back to the original when the browser cannot help", async (t) => {
  t.after(resetBrowser);
  const original = new Blob([new Uint8Array(1000)], { type: "image/jpeg" });
  fakeBrowser({ context: false });
  assert.equal(await shrinkImage(original), original);
  fakeBrowser({ outType: "image/png" }); // no WebP encoder (older Safari)
  assert.equal(await shrinkImage(original), original);
  fakeBrowser({ decodeFails: true });
  assert.equal(await shrinkImage(original), original);
  fakeBrowser({ width: 800, height: 600, outSize: 990 }); // small photo, under 10 % gain
  assert.equal(await shrinkImage(original), original);
});
