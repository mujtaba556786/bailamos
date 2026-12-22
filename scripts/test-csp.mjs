// The Content-Security-Policy as the middleware really sends it. Google Analytics 4 reports to regional hosts such as
// region1.analytics.google.com; without the subdomain entry the browser blocks every hit. Run: npm run test:csp
import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server.js";
import { NextResponse } from "next/server"; // the test stand-in (scripts/test-hooks), the same one the middleware gets
import { middleware } from "../middleware.ts";

// The stand-in has no next(): "pass the request on" is an empty answer here; the middleware adds its headers to it.
NextResponse.next ??= () => new Response(null);

async function policy(url = "https://bailamos-waldcafe.de/admin") {
  const header = (await middleware(new NextRequest(url))).headers.get("Content-Security-Policy");
  return Object.fromEntries(header.split("; ").map((part) => { const [name, ...sources] = part.split(" "); return [name, sources]; }));
}
// Matching as browsers do it: "https://*.host" covers subdomains only, never the host itself.
const allows = (sources, url) => sources.some((source) => {
  const { protocol, hostname } = new URL(url);
  return source.startsWith("https://*.") ? protocol === "https:" && hostname.endsWith(source.slice("https://*".length)) : source === `${protocol}//${hostname}`;
});

test("connect-src allows the regional Google Analytics hosts", async () => {
  const connect = (await policy())["connect-src"];
  assert.ok(connect.includes("https://*.analytics.google.com"));
  assert.ok(allows(connect, "https://region1.analytics.google.com/g/collect"), "the blocked address from the live site");
  assert.ok(allows(connect, "https://region1.google-analytics.com/g/collect") && allows(connect, "https://analytics.google.com/g/collect"));
  for (const url of ["https://evil.example/", "https://analytics.google.com.evil.example/", "https://evilanalytics.google.com/", "http://region1.analytics.google.com/"]) assert.ok(!allows(connect, url), url);
});

test("the existing Google and Facebook entries are still in connect-src", async () => {
  const connect = (await policy())["connect-src"];
  for (const source of ["'self'", "https://www.google-analytics.com", "https://analytics.google.com", "https://*.google-analytics.com", "https://www.googletagmanager.com", "https://*.googletagmanager.com",
    "https://www.facebook.com", "https://connect.facebook.net", "https://www.google.com", "https://google.com", "https://www.google.de", "https://googleads.g.doubleclick.net", "https://www.googleadservices.com",
    "https://*.doubleclick.net", "https://pagead2.googlesyndication.com"]) assert.ok(connect.includes(source), source);
});

test("connect-src has no bare wildcard or scheme, and the new entry is in no other directive", async () => {
  const { "connect-src": connect, ...others } = await policy();
  for (const source of ["*", "https:", "http:", "https://*", "data:", "blob:", "wss:"]) assert.ok(!connect.includes(source), source);
  for (const [name, sources] of Object.entries(others)) assert.ok(!sources.some((source) => source.includes("analytics.google.com")), name);
});
