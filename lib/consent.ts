// Cookie consent (DSGVO / § 25 TDDDG) with Google Consent Mode v2, "basic" mode:
// the consent default is set to "denied" before Google Tag Manager is loaded, and GTM itself is loaded only
// after the visitor allows Statistik or Marketing. Without a choice, or with "Nur notwendige", no Google script loads.
// The choice is stored in this browser (localStorage) so the banner does not ask again; the footer link reopens it.

export const CONSENT_STORAGE_KEY = 'bailamos-consent-v2';
// The earlier banner (one Accept/Decline for analytics only). Its answer did not cover marketing, so it is dropped
// and the visitor is asked again with the new choices.
export const LEGACY_CONSENT_KEY = 'bailamos-analytics-consent';
export const CONSENT_VERSION = 2;
// Asked again after 12 months, as German supervisory authorities recommend.
export const CONSENT_MAX_AGE_MS = 365 * 86_400_000;
export const OPEN_CONSENT_EVENT = 'bailamos:open-consent';

export type ConsentChoice = { analytics: boolean; marketing: boolean };
export type StoredConsent = ConsentChoice & { v: number; at: number };
export type ConsentValue = 'granted' | 'denied';
export type ConsentModeState = {
  ad_storage: ConsentValue;
  ad_user_data: ConsentValue;
  ad_personalization: ConsentValue;
  analytics_storage: ConsentValue;
};

export const ACCEPT_ALL: ConsentChoice = { analytics: true, marketing: true };
export const ONLY_NECESSARY: ConsentChoice = { analytics: false, marketing: false };

// Everything denied until the visitor decides. wait_for_update gives the stored choice 500 ms to arrive.
export const DEFAULT_CONSENT: ConsentModeState & { wait_for_update: number } = {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  wait_for_update: 500,
};

const value = (on: boolean): ConsentValue => (on ? 'granted' : 'denied');

// Marketing covers all three Google Ads signals (conversion cookies, sending user data, personalisation).
export function consentModeState(choice: ConsentChoice): ConsentModeState {
  return {
    ad_storage: value(choice.marketing),
    ad_user_data: value(choice.marketing),
    ad_personalization: value(choice.marketing),
    analytics_storage: value(choice.analytics),
  };
}

// GTM (and GA4) load only when at least one optional category is allowed.
export function tagsAllowed(choice: ConsentChoice | null): boolean {
  return Boolean(choice && (choice.analytics || choice.marketing));
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// The stored choice, or null when the banner has to ask (nothing stored, old format, broken, or older than 12 months).
export function readConsent(storage: StorageLike | undefined, now = Date.now()): StoredConsent | null {
  if (!storage) return null;
  try {
    const raw = JSON.parse(storage.getItem(CONSENT_STORAGE_KEY) || 'null') as Partial<StoredConsent> | null;
    if (!raw || typeof raw !== 'object' || raw.v !== CONSENT_VERSION) return null;
    if (typeof raw.analytics !== 'boolean' || typeof raw.marketing !== 'boolean' || typeof raw.at !== 'number') return null;
    if (raw.at > now + 60_000 || now - raw.at > CONSENT_MAX_AGE_MS) return null;
    return { v: CONSENT_VERSION, analytics: raw.analytics, marketing: raw.marketing, at: raw.at };
  } catch {
    return null;
  }
}

export function saveConsent(storage: StorageLike | undefined, choice: ConsentChoice, now = Date.now()): StoredConsent {
  const stored: StoredConsent = { v: CONSENT_VERSION, analytics: Boolean(choice.analytics), marketing: Boolean(choice.marketing), at: now };
  try {
    storage?.setItem(CONSENT_STORAGE_KEY, JSON.stringify(stored));
    storage?.removeItem(LEGACY_CONSENT_KEY);
  } catch {
    // Private windows can block storage: the choice still applies to this page view, the banner asks again next time.
  }
  return stored;
}

// True when the visitor allowed marketing (used by first-party attribution to decide whether it may store anything).
export function marketingAllowed(storage: StorageLike | undefined, now = Date.now()): boolean {
  return Boolean(readConsent(storage, now)?.marketing);
}

export function analyticsAllowed(storage: StorageLike | undefined, now = Date.now()): boolean {
  return Boolean(readConsent(storage, now)?.analytics);
}

// Withdrawing consent must also remove what Google and Meta already stored. Only these tracking cookies are removed.
export const TRACKING_COOKIE = /^(_ga(_.*)?|_gid|_gat.*|_gcl_.*|_gac_.*|FPGCLAW|FPID|_fbp|_fbc)$/;
export function trackingCookiesToDelete(cookieHeader: string): string[] {
  return cookieHeader
    .split(';')
    .map((part) => part.split('=')[0].trim())
    .filter((name) => TRACKING_COOKIE.test(name));
}

// Expiry strings that clear a cookie on this host and on the parent domain (GA/Meta set it on ".bailamos-waldcafe.de").
export function cookieDeletions(name: string, hostname: string): string[] {
  const expire = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  const parts = hostname.split('.');
  const domains = new Set<string>();
  for (let i = 0; i < parts.length - 1; i++) domains.add(parts.slice(i).join('.'));
  return [expire, ...[...domains].map((domain) => `${expire}; domain=.${domain}`)];
}
