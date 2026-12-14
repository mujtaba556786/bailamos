// Where a guest came from (first-party only): utm_* parameters, Google/Meta click ids and the referrer are
// reduced to one allowlisted source, a campaign and a medium. Click ids themselves are never stored
// (attribution-store.ts only carries Google's click id in internal links, for Google's own conversion linker).
// The same rules run in the browser (capture) and on the server (validation before saving).

export const PAID_SOURCES = ['facebook', 'instagram', 'google_ads'] as const;
// google_business = the website link in the Google Business Profile (free, not an ad).
export const KNOWN_SOURCES = [...PAID_SOURCES, 'google_organic', 'google_business', 'direct'] as const;

// Untagged-for-ads Google links: the Business Profile link is tagged utm_source=google with utm_campaign=gbp
// or utm_medium=organic. Without an ad click id these are the free profile, not Google Ads.
export function isGoogleBusinessLink(campaign: string | null, medium: string | null) {
  return campaign === 'gbp' || medium === 'organic' || medium === 'gbp' || medium === 'local';
}
export type Attribution = { source: string; campaign: string | null; medium: string | null };

const OWN_HOSTS = /(^|\.)bailamos-waldcafe\.de$|^localhost$|^127\.0\.0\.1$/;
const TOKEN = /^[a-z0-9_-]{1,64}$/;
// A referrer domain: lowercase host name, no port, at most 64 characters.
const DOMAIN = /^(?=.{1,64}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

// Campaign/medium: lowercase, spaces to "-", only [a-z0-9_-], max 64 characters. Anything else is dropped.
export function cleanToken(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const token = value.trim().toLowerCase().replace(/\s+/g, '-');
  return TOKEN.test(token) ? token : null;
}

// A source is either one of the known names or a plain referrer domain (e.g. "tripadvisor.de").
export function validSource(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const source = value.trim().toLowerCase();
  if ((KNOWN_SOURCES as readonly string[]).includes(source)) return source;
  return DOMAIN.test(source) && !OWN_HOSTS.test(source) ? source : null;
}

function hostOf(referrer: string) {
  try { return new URL(referrer).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

// Reduces a landing URL (+ referrer) to one source. Returns "direct" when nothing points anywhere.
export function deriveAttribution(url: string, referrer = ''): Attribution {
  let params: URLSearchParams;
  try { params = new URL(url, 'https://bailamos-waldcafe.de').searchParams; } catch { params = new URLSearchParams(); }
  // Carried over from a previous page of the same visit (see attribution-store.decorateInternalLink).
  const carried = parseAttribution({ source: params.get('bsrc'), campaign: params.get('bcmp'), medium: params.get('bmed') });
  if (carried) return carried;
  const rawSource = (params.get('utm_source') || '').trim().toLowerCase();
  const utmSource = cleanToken(rawSource) || validSource(rawSource);
  const campaign = cleanToken(params.get('utm_campaign'));
  const medium = cleanToken(params.get('utm_medium'));
  const host = hostOf(referrer);
  const fromHost = (pattern: RegExp) => pattern.test(host);
  let source: string;
  if (utmSource === 'instagram' || utmSource === 'ig') source = 'instagram';
  else if (utmSource === 'facebook' || utmSource === 'fb' || utmSource === 'meta' || params.has('fbclid')) source = fromHost(/(^|\.)instagram\.com$/) ? 'instagram' : 'facebook';
  else if (params.has('gclid') || params.has('gbraid') || params.has('wbraid')) source = 'google_ads';
  else if (utmSource === 'google') source = isGoogleBusinessLink(campaign, medium) ? 'google_business' : 'google_ads';
  else if (utmSource) source = validSource(utmSource) || 'direct';
  else if (!host || OWN_HOSTS.test(host)) source = 'direct';
  else if (fromHost(/(^|\.)google\.[a-z.]{2,6}$/)) source = 'google_organic';
  else if (fromHost(/(^|\.)instagram\.com$/)) source = 'instagram';
  else if (fromHost(/(^|\.)(facebook\.com|fb\.com|fb\.me)$/)) source = 'facebook';
  else source = validSource(host) || 'direct';
  return { source, campaign, medium };
}

// Server side: re-validates whatever the browser sent. Missing or invalid → no attribution (stored as NULL = "unknown").
export function parseAttribution(value: unknown): Attribution | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const source = validSource(v.source);
  if (!source) return null;
  return { source, campaign: cleanToken(v.campaign), medium: cleanToken(v.medium) };
}

// Last non-direct click wins: a direct visit never replaces a stored ad or referral source.
export function mergeAttribution(stored: Attribution | null, current: Attribution): Attribution {
  if (current.source === 'direct' && stored) return stored;
  return current;
}
