// Google reviews for the homepage: Google Places API (New), Place Details, called on the server only.
// The API key is sent in a header (never in the URL, never to the browser) and results are cached in memory.
// Reviews are shown exactly as Google returns them: no editing, no filtering.

export type GoogleReview = {
  text: string;
  rating: number;
  author: string;
  authorUrl: string;
  photoUrl: string;
  relativeTime: string;
};

export type GoogleReviewSummary = {
  rating: number;
  count: number;
  mapsUrl: string;
  writeUrl: string;
  reviews: GoogleReview[];
};

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

const TTL_MS = 4 * 60 * 60 * 1000; // successful results: 4 hours
const RETRY_MS = 10 * 60 * 1000; // failed lookups: try again after 10 minutes
const FIELDS = "id,rating,userRatingCount,googleMapsUri,reviews";
const cache = new Map<string, { at: number; ttl: number; value: GoogleReviewSummary | null }>();

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
const text = (value: unknown) => (typeof value === "string" ? value : "");
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const https = (value: unknown) => (typeof value === "string" && value.startsWith("https://") ? value : "");

// Maps the Place Details response to what the homepage needs. Returns null when the response has no rating.
export function parsePlaceDetails(json: unknown, placeId: string): GoogleReviewSummary | null {
  if (!json || typeof json !== "object") return null;
  const place = json as Record<string, unknown>;
  const rating = number(place.rating);
  if (!rating) return null;
  const rawReviews = Array.isArray(place.reviews) ? place.reviews : [];
  const reviews: GoogleReview[] = rawReviews.map((item) => {
    const review = record(item);
    const author = record(review.authorAttribution);
    return {
      text: text(record(review.text).text) || text(record(review.originalText).text),
      rating: number(review.rating),
      author: text(author.displayName),
      authorUrl: https(author.uri),
      photoUrl: https(author.photoUri),
      relativeTime: text(review.relativePublishTimeDescription),
    };
  });
  return {
    rating,
    count: number(place.userRatingCount),
    mapsUrl: https(place.googleMapsUri) || `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`,
    writeUrl: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`,
    reviews,
  };
}

// Returns null when the key or place ID is missing, the call fails, or the response is unusable.
export async function fetchGoogleReviews(options: { apiKey?: string; placeId?: string; locale: "de" | "en"; fetcher?: Fetcher; now?: number }): Promise<GoogleReviewSummary | null> {
  const { apiKey, placeId, locale, fetcher = fetch, now = Date.now() } = options;
  if (!apiKey || !placeId) return null;
  const key = `${placeId}:${locale}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < hit.ttl) return hit.value;

  let value: GoogleReviewSummary | null = null;
  let ttl = RETRY_MS;
  try {
    const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=${locale}`;
    const response = await fetcher(url, { headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": FIELDS } });
    if (response.ok) {
      value = parsePlaceDetails(await response.json(), placeId);
      if (value) ttl = TTL_MS;
      else console.warn("google-reviews: response had no rating");
    } else {
      // Status code and Google's short error code only; the message can echo the submitted values.
      const body = record(await response.json().catch(() => ({})));
      const error = record(body.error);
      console.warn(`google-reviews: HTTP ${response.status} ${text(error.status)}`);
    }
  } catch (cause) {
    value = null; // network error: fall back, retry later
    console.warn(`google-reviews: request failed ${String(cause).slice(0, 120)}`);
  }
  cache.set(key, { at: now, ttl, value });
  return value;
}

export function clearGoogleReviewCache() {
  cache.clear();
}
