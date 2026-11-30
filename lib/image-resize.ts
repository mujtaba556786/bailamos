// Phone-sized images through Cloudflare Image Transformations.
// The Image component already asks for sizes like /_next/image?url=/menu.webp&w=640&q=75, but vinext only
// redirects those to the full-size original. middleware.ts sends them here: the Worker fetches the original
// with Cloudflare's `cf.image` options and returns the resized copy. If transformations are switched off for
// the zone, or anything fails, it returns null and the request falls back to the original (today's behaviour).

// Widths the Image component may ask for (vinext defaults: device sizes + image sizes).
export const ALLOWED_WIDTHS = [16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type ResizeParams = { source: string; width: number; quality: number };

/** Reads and checks the query; only same-site paths and known widths are resized. */
export function parseResizeRequest(url: URL): ResizeParams | null {
  if (url.pathname.replace(/\/$/, "") !== "/_next/image") return null;
  if (LOCAL_HOSTS.has(url.hostname)) return null; // no Cloudflare edge locally
  const source = url.searchParams.get("url") ?? "";
  const width = Number(url.searchParams.get("w"));
  const quality = Number(url.searchParams.get("q") ?? 75);
  if (!source.startsWith("/") || source.startsWith("//") || source.includes("\\") || source.startsWith("/_next/image")) return null;
  if (/\.svg($|\?)/i.test(source)) return null;
  if (!ALLOWED_WIDTHS.includes(width)) return null;
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) return null;
  return { source, width, quality };
}

/** WebP when the browser supports it (every current browser), otherwise Cloudflare keeps the original format.
 *  AVIF was tested on the restaurant's photos (30 Nov 2026): at the same quality it was larger and slower to make. */
export function pickFormat(accept: string | null): "webp" | undefined {
  return accept?.includes("image/webp") ? "webp" : undefined;
}

/** Uploaded media never change under the same address (random or versioned keys); built-in files may change on deploy. */
export function cacheControlFor(source: string) {
  return source.startsWith("/api/media/") ? "public, max-age=31536000, immutable" : "public, max-age=86400";
}

type Fetcher = (input: string, init: RequestInit & { cf?: unknown }) => Promise<Response>;

/** The resized image, or null to fall back to the original. */
export async function resizeImage(request: Request, fetcher: Fetcher = fetch): Promise<Response | null> {
  const url = new URL(request.url);
  const params = parseResizeRequest(url);
  if (!params) return null;
  // Never resize the resizer's own fetches (Cloudflare marks them with "via: image-resizing").
  if (/image-resizing/i.test(request.headers.get("via") ?? "")) return null;
  const format = pickFormat(request.headers.get("accept"));
  try {
    const response = await fetcher(new URL(params.source, url.origin).toString(), {
      headers: { accept: request.headers.get("accept") ?? "image/*" },
      cf: { image: { width: params.width, quality: params.quality, fit: "scale-down", ...(format ? { format } : {}) } },
    });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("image/") || type.includes("svg")) return null;
    const headers = new Headers({ "content-type": type, "cache-control": cacheControlFor(params.source), vary: "Accept", "x-content-type-options": "nosniff" });
    const length = response.headers.get("content-length");
    if (length) headers.set("content-length", length);
    return new Response(response.body, { status: 200, headers });
  } catch {
    return null;
  }
}
