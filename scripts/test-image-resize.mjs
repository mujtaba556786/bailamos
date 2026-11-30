// Phone-sized images through Cloudflare: which requests are resized, format choice, fallbacks. Run: npm run test:image-resize
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALLOWED_WIDTHS, cacheControlFor, parseResizeRequest, pickFormat, resizeImage } from "../lib/image-resize.ts";

const SITE = "https://bailamos-waldcafe.de";
const img = (query, host = SITE) => new URL(`${host}/_next/image?${query}`);
const MEDIA = encodeURIComponent("/api/media/marketing%2Fsite%2Fmenu-images%2Fsopa.webp");

test("only same-site images at known widths are resized", () => {
  assert.deepEqual(parseResizeRequest(img(`url=${MEDIA}&w=640&q=75`)), { source: "/api/media/marketing%2Fsite%2Fmenu-images%2Fsopa.webp", width: 640, quality: 75 });
  assert.deepEqual(parseResizeRequest(img("url=%2Flogo.jpg&w=128")), { source: "/logo.jpg", width: 128, quality: 75 });
  assert.equal(parseResizeRequest(new URL(`${SITE}/menu`)), null);
  assert.equal(parseResizeRequest(img(`url=${MEDIA}&w=640`, "http://127.0.0.1:8787")), null); // local preview
  assert.equal(parseResizeRequest(img("url=https%3A%2F%2Fevil.example%2Fx.jpg&w=640")), null);
  assert.equal(parseResizeRequest(img("url=%2F%2Fevil.example%2Fx.jpg&w=640")), null);
  assert.equal(parseResizeRequest(img("url=%2F_next%2Fimage%3Furl%3Dx&w=640")), null);
  assert.equal(parseResizeRequest(img("url=%2Fx.svg&w=640")), null);
  assert.equal(parseResizeRequest(img("url=%2Fx.jpg&w=641")), null);
  assert.equal(parseResizeRequest(img("url=%2Fx.jpg&w=640&q=0")), null);
  assert.equal(parseResizeRequest(img("url=%2Fx.jpg&w=640&q=101")), null);
  assert.equal(parseResizeRequest(img("w=640")), null);
  assert.ok(ALLOWED_WIDTHS.includes(640) && ALLOWED_WIDTHS.includes(3840));
});

test("format follows what the browser accepts", () => {
  assert.equal(pickFormat("image/avif,image/webp,*/*"), "webp");
  assert.equal(pickFormat("image/webp,*/*"), "webp");
  assert.equal(pickFormat("image/png,*/*"), undefined);
  assert.equal(pickFormat(null), undefined);
});

test("uploads are cached for a year, built-in files for a day", () => {
  assert.equal(cacheControlFor("/api/media/marketing%2Fa.webp"), "public, max-age=31536000, immutable");
  assert.equal(cacheControlFor("/restaurant/bar.jpg"), "public, max-age=86400");
});

const request = (query, headers = {}) => new Request(img(query), { headers: { accept: "image/avif,image/webp,*/*", ...headers } });
const imageResponse = (type = "image/webp", status = 200) => new Response(new Uint8Array(50), { status, headers: { "content-type": type, "content-length": "50" } });

test("asks Cloudflare for the right size and format and returns the small copy", async () => {
  let seen;
  const response = await resizeImage(request(`url=${MEDIA}&w=640&q=70`), async (input, init) => { seen = { input, init }; return imageResponse(); });
  assert.equal(seen.input, `${SITE}/api/media/marketing%2Fsite%2Fmenu-images%2Fsopa.webp`);
  assert.deepEqual(seen.init.cf, { image: { width: 640, quality: 70, fit: "scale-down", format: "webp" } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.equal(response.headers.get("vary"), "Accept");
  assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(response.headers.get("content-length"), "50");
  response.headers.set("x-test", "1"); // middleware adds security headers, so headers must be writable
});

test("no format is forced when the browser takes neither AVIF nor WebP", async () => {
  let cf;
  await resizeImage(request("url=%2Fx.jpg&w=640", { accept: "image/jpeg" }), async (_i, init) => { cf = init.cf; return imageResponse("image/jpeg"); });
  assert.deepEqual(cf, { image: { width: 640, quality: 75, fit: "scale-down" } });
});

test("falls back to the original (null) when resizing is not possible", async () => {
  const never = async () => { throw new Error("must not fetch"); };
  assert.equal(await resizeImage(new Request(`${SITE}/menu`), never), null);
  assert.equal(await resizeImage(request("url=%2Fx.jpg&w=640", { via: "1.1 image-resizing" }), never), null);
  assert.equal(await resizeImage(request("url=%2Fx.jpg&w=640"), async () => imageResponse("image/jpeg", 404)), null);
  assert.equal(await resizeImage(request("url=%2Fx.jpg&w=640"), async () => imageResponse("text/html")), null);
  assert.equal(await resizeImage(request("url=%2Fx.jpg&w=640"), async () => imageResponse("image/svg+xml")), null);
  assert.equal(await resizeImage(request("url=%2Fx.jpg&w=640"), async () => { throw new Error("offline"); }), null);
  const noLength = await resizeImage(request("url=%2Fx.jpg&w=640"), async () => new Response("x", { headers: { "content-type": "image/webp" } }));
  assert.equal(noLength.headers.get("content-length"), null);
});

test("without an Accept header the image still resizes", async () => {
  let init;
  await resizeImage(new Request(img("url=%2Fx.jpg&w=640")), async (_i, options) => { init = options; return imageResponse("image/jpeg"); });
  assert.equal(init.headers.accept, "image/*");
});
