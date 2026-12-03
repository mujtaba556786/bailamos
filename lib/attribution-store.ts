// Browser side: keeps the guest's source until they book.
// Without cookie consent it lives only in memory for this visit (§ 25 TDDDG: nothing stored on the device).
// After marketing consent it is also kept in localStorage for 30 days, so a later visit still knows the source.
// Ad click ids (Google gclid/gbraid/wbraid, Meta fbclid) are never stored or sent to our server: they only travel in
// the URL of internal links, so Google's conversion linker and the Meta Pixel still find them when the visitor
// accepts marketing cookies on a later page.
import { marketingAllowed } from './consent.ts';
import { deriveAttribution, mergeAttribution, parseAttribution, type Attribution } from './attribution.ts';

export const ATTRIBUTION_KEY = 'bailamos-source';
export const ATTRIBUTION_DAYS = 30;
type Stored = Attribution & { at: number };
type BrowserLike = { location: { href: string }; document: { referrer: string }; localStorage: Storage };

let memory: Stored | null = null;
export const CLICK_ID_PARAMS = ['gclid', 'gbraid', 'wbraid', 'fbclid'] as const;
type ClickIds = Partial<Record<(typeof CLICK_ID_PARAMS)[number], string>>;
let clickIds: ClickIds = {};
// Click ids are URL-safe base64-like tokens; anything else is not carried.
const CLICK_ID = /^[A-Za-z0-9_-]{8,500}$/;

function consented(win: BrowserLike) {
  try { return marketingAllowed(win.localStorage); } catch { return false; }
}

// Click ids in this URL (validated). A new ad click replaces the ids of an earlier one.
export function clickIdsFrom(href: string): ClickIds {
  let params: URLSearchParams;
  try { params = new URL(href, 'https://bailamos-waldcafe.de').searchParams; } catch { return {}; }
  const found: ClickIds = {};
  for (const name of CLICK_ID_PARAMS) {
    const value = params.get(name);
    if (value && CLICK_ID.test(value)) found[name] = value;
  }
  return found;
}

export function currentClickIds(): ClickIds { return { ...clickIds }; }

// Before Google Tag Manager loads after consent: puts a remembered click id back into the address bar
// (history.replaceState, no reload), because the conversion linker and the Meta Pixel read it from there.
export function urlWithClickIds(href: string): string {
  const ids = Object.entries(clickIds);
  if (!ids.length) return href;
  let url: URL;
  try { url = new URL(href); } catch { return href; }
  if (CLICK_ID_PARAMS.some((name) => url.searchParams.has(name))) return href;
  for (const [name, value] of ids) url.searchParams.set(name, value);
  return url.toString();
}

function readStored(win: BrowserLike, now: number): Stored | null {
  if (!consented(win)) return null;
  try {
    const raw = JSON.parse(win.localStorage.getItem(ATTRIBUTION_KEY) || 'null') as Stored | null;
    const parsed = parseAttribution(raw);
    if (!parsed || typeof raw?.at !== 'number' || now - raw.at > ATTRIBUTION_DAYS * 86_400_000) return null;
    return { ...parsed, at: raw.at };
  } catch { return null; }
}

function persist(win: BrowserLike, value: Stored) {
  if (!consented(win)) return;
  try { win.localStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(value)); } catch { /* private mode: memory only */ }
}

// Called on every page load / navigation.
export function captureAttribution(win: BrowserLike, now = Date.now()): Attribution {
  const current = deriveAttribution(win.location.href, win.document.referrer);
  const ids = clickIdsFrom(win.location.href);
  if (Object.keys(ids).length) clickIds = ids;
  const previous = memory || readStored(win, now);
  const merged = mergeAttribution(previous, current);
  memory = merged === previous && previous ? previous : { ...merged, at: now };
  persist(win, memory);
  return { source: memory.source, campaign: memory.campaign, medium: memory.medium };
}

// Sent with the reservation. Falls back to "direct" when nothing was captured.
export function currentAttribution(win: BrowserLike, now = Date.now()): Attribution {
  const value = memory || readStored(win, now);
  if (value) persist(win, value);
  return value ? { source: value.source, campaign: value.campaign, medium: value.medium } : { source: 'direct', campaign: null, medium: null };
}

// Without consent nothing may be stored on the device, and the site's links reload the page (memory is lost).
// So internal links carry the source in the URL instead: ?bsrc=…&bcmp=…&bmed=… (validated again on arrival),
// plus the ad click id, which Google's conversion linker / the Meta Pixel need once the visitor accepts marketing.
export function decorateInternalLink(win: BrowserLike & { location: { href: string; origin?: string } }, href: string): string {
  if (consented(win)) return href;
  const ids = Object.entries(clickIds);
  const carrySource = Boolean(memory && memory.source !== 'direct');
  if (!carrySource && !ids.length) return href;
  let target: URL, here: URL;
  try { here = new URL(win.location.href); target = new URL(href, here); } catch { return href; }
  if (target.origin !== here.origin || target.pathname.startsWith('/api/') || target.pathname.startsWith('/admin')) return href;
  for (const [name, value] of ids) target.searchParams.set(name, value);
  if (!carrySource || !memory) return target.toString();
  target.searchParams.set('bsrc', memory.source);
  if (memory.campaign) target.searchParams.set('bcmp', memory.campaign); else target.searchParams.delete('bcmp');
  if (memory.medium) target.searchParams.set('bmed', memory.medium); else target.searchParams.delete('bmed');
  return target.toString();
}

export function resetAttributionMemory() { memory = null; clickIds = {}; }
