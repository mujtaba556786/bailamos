// Browser side: keeps the guest's source until they book.
// Without cookie consent it lives only in memory for this visit (§ 25 TDDDG: nothing stored on the device).
// After consent it is also kept in localStorage for 30 days, so a later visit still knows the source.
import { CONSENT_KEY } from './analytics.ts';
import { deriveAttribution, mergeAttribution, parseAttribution, type Attribution } from './attribution.ts';

export const ATTRIBUTION_KEY = 'bailamos-source';
export const ATTRIBUTION_DAYS = 30;
type Stored = Attribution & { at: number };
type BrowserLike = { location: { href: string }; document: { referrer: string }; localStorage: Storage };

let memory: Stored | null = null;

function consented(win: BrowserLike) {
  try { return win.localStorage.getItem(CONSENT_KEY) === 'granted'; } catch { return false; }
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
// So internal links carry the source in the URL instead: ?bsrc=…&bcmp=…&bmed=… (validated again on arrival).
export function decorateInternalLink(win: BrowserLike & { location: { href: string; origin?: string } }, href: string): string {
  if (!memory || memory.source === 'direct' || consented(win)) return href;
  let target: URL, here: URL;
  try { here = new URL(win.location.href); target = new URL(href, here); } catch { return href; }
  if (target.origin !== here.origin || target.pathname.startsWith('/api/') || target.pathname.startsWith('/admin')) return href;
  target.searchParams.set('bsrc', memory.source);
  if (memory.campaign) target.searchParams.set('bcmp', memory.campaign); else target.searchParams.delete('bcmp');
  if (memory.medium) target.searchParams.set('bmed', memory.medium); else target.searchParams.delete('bmed');
  return target.toString();
}

export function resetAttributionMemory() { memory = null; }
