// Google reviews: Places API mapping, caching, and failure fallback. The Places API is mocked; no network calls.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { clearGoogleReviewCache, fetchGoogleReviews, parsePlaceDetails } from "../lib/google-reviews.ts";

const PLACE = "ChIJtest123";
const payload = {
  id: PLACE,
  rating: 5,
  userRatingCount: 3,
  googleMapsUri: "https://maps.google.com/?cid=1",
  reviews: [
    { rating: 5, text: { text: "Tolle Tacos & <b>sehr</b> lecker", languageCode: "de" }, authorAttribution: { displayName: "Anna", uri: "https://www.google.com/maps/contrib/1", photoUri: "https://lh3.example/a.jpg" }, relativePublishTimeDescription: "vor 2 Tagen" },
    { rating: 4, originalText: { text: "Schöne Bar" }, authorAttribution: { displayName: "Ben" }, relativePublishTimeDescription: "vor 1 Woche" },
  ],
};

const okFetch = (body) => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  fetcher.calls = calls;
  return fetcher;
};

beforeEach(() => clearGoogleReviewCache());

test("review text is kept exactly as returned (no editing, no HTML parsing)", () => {
  const summary = parsePlaceDetails(payload, PLACE);
  assert.equal(summary.reviews[0].text, "Tolle Tacos & <b>sehr</b> lecker");
  assert.equal(summary.reviews[1].text, "Schöne Bar", "falls back to originalText");
  assert.equal(summary.rating, 5);
  assert.equal(summary.count, 3);
  assert.equal(summary.reviews.length, 2, "no reviews are filtered out");
});

test("unsafe links are dropped; maps fallback points at the place", () => {
  const summary = parsePlaceDetails({ rating: 4.5, googleMapsUri: "javascript:alert(1)", reviews: [{ authorAttribution: { uri: "http://insecure", photoUri: "data:x" } }] }, PLACE);
  assert.equal(summary.mapsUrl, `https://www.google.com/maps/place/?q=place_id:${PLACE}`);
  assert.equal(summary.reviews[0].authorUrl, "");
  assert.equal(summary.reviews[0].photoUrl, "");
});

test("response without a rating is unusable", () => {
  assert.equal(parsePlaceDetails({ reviews: [] }, PLACE), null);
  assert.equal(parsePlaceDetails(null, PLACE), null);
});

test("success is cached: a second call within the TTL does not hit the API", async () => {
  const fetcher = okFetch(payload);
  const first = await fetchGoogleReviews({ apiKey: "k", placeId: PLACE, locale: "de", fetcher, now: 0 });
  const second = await fetchGoogleReviews({ apiKey: "k", placeId: PLACE, locale: "de", fetcher, now: 60_000 });
  assert.equal(fetcher.calls.length, 1);
  assert.deepEqual(second, first);
});

test("cache expires after the TTL and refreshes", async () => {
  const fetcher = okFetch(payload);
  await fetchGoogleReviews({ apiKey: "k", placeId: PLACE, locale: "de", fetcher, now: 0 });
  await fetchGoogleReviews({ apiKey: "k", placeId: PLACE, locale: "de", fetcher, now: 5 * 60 * 60 * 1000 });
  assert.equal(fetcher.calls.length, 2);
});

test("key is sent in a header, not in the URL; language follows the locale", async () => {
  const fetcher = okFetch(payload);
  await fetchGoogleReviews({ apiKey: "SECRET-KEY", placeId: PLACE, locale: "en", fetcher, now: 0 });
  const { url, init } = fetcher.calls[0];
  assert.equal(init.headers["X-Goog-Api-Key"], "SECRET-KEY");
  assert.ok(!url.includes("SECRET-KEY"), "key must not appear in the URL");
  assert.ok(url.includes("languageCode=en"));
  assert.ok(init.headers["X-Goog-FieldMask"].includes("reviews"));
});

test("missing key or place ID: no call, null (fallback)", async () => {
  const fetcher = okFetch(payload);
  assert.equal(await fetchGoogleReviews({ apiKey: "", placeId: PLACE, locale: "de", fetcher, now: 0 }), null);
  assert.equal(await fetchGoogleReviews({ apiKey: "k", placeId: undefined, locale: "de", fetcher, now: 0 }), null);
  assert.equal(fetcher.calls.length, 0);
});

test("HTTP error and network error return null and retry after 10 minutes", async () => {
  let calls = 0;
  const failing = async () => { calls++; return new Response("quota", { status: 429 }); };
  assert.equal(await fetchGoogleReviews({ apiKey: "k", placeId: PLACE, locale: "de", fetcher: failing, now: 0 }), null);
  assert.equal(await fetchGoogleReviews({ apiKey: "k", placeId: PLACE, locale: "de", fetcher: failing, now: 60_000 }), null);
  assert.equal(calls, 1, "failure is cached for the retry window");
  const network = async () => { throw new Error("offline"); };
  assert.equal(await fetchGoogleReviews({ apiKey: "k", placeId: PLACE, locale: "de", fetcher: network, now: 11 * 60 * 1000 }), null);
});
