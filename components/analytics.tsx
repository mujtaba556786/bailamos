"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { GA_MEASUREMENT_ID, GTM_CONTAINER_ID } from "../lib/analytics";
import { currentAttribution, urlWithClickIds } from "../lib/attribution-store";
import { flushPendingConversions } from "../lib/conversion-tracking";
import {
  ACCEPT_ALL, CONSENT_STORAGE_KEY, DEFAULT_CONSENT, ONLY_NECESSARY, OPEN_CONSENT_EVENT, consentModeState, cookieDeletions,
  trackingCookiesToDelete, readConsent, saveConsent, tagsAllowed, type ConsentChoice,
} from "../lib/consent";

type GtagWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void; __bailamosConsentDefault?: boolean; __bailamosGtmLoaded?: boolean; __bailamosGaLoaded?: boolean };

// gtag() only queues commands in the dataLayer; Google's scripts read them once they load (basic consent mode).
function gtag(...args: unknown[]) {
  const w = window as GtagWindow;
  w.dataLayer = w.dataLayer || [];
  // Google's tags expect the Arguments object, exactly like the official snippet.
  // eslint-disable-next-line prefer-rest-params
  w.dataLayer.push(arguments);
  void args;
}

function storage() {
  try { return window.localStorage; } catch { return undefined; }
}

// The stored choice as a raw string, read through useSyncExternalStore (no state copy, no hydration mismatch).
const CHANGED_EVENT = "bailamos:consent-changed";
const SERVER = "__server__";
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED_EVENT, onChange);
  return () => { window.removeEventListener("storage", onChange); window.removeEventListener(CHANGED_EVENT, onChange); };
}
function rawConsent() {
  try { return window.localStorage.getItem(CONSENT_STORAGE_KEY) || ""; } catch { return ""; }
}

function setConsentDefault() {
  const w = window as GtagWindow;
  if (w.__bailamosConsentDefault) return;
  w.__bailamosConsentDefault = true;
  w.gtag = w.gtag || gtag;
  gtag("consent", "default", DEFAULT_CONSENT);
  // Without marketing consent, Google Ads must not use ad click data (only relevant when GTM loads for Statistik).
  gtag("set", "ads_data_redaction", true);
}

function loadScript(src: string) {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

// Applies a choice: consent update first, then (only if something was allowed) Tag Manager / GA4.
function applyChoice(choice: ConsentChoice) {
  const w = window as GtagWindow;
  setConsentDefault();
  gtag("consent", "update", consentModeState(choice));
  if (!tagsAllowed(choice)) return;
  if (choice.marketing) {
    // The conversion linker / Meta Pixel read the ad click id from the address bar; put it back if an earlier page had it.
    const href = urlWithClickIds(window.location.href);
    if (href !== window.location.href) window.history.replaceState(window.history.state, "", href);
    currentAttribution(window); // keep the ad source for 30 days now that storing is allowed
  }
  if (GTM_CONTAINER_ID && !w.__bailamosGtmLoaded) {
    w.__bailamosGtmLoaded = true;
    w.dataLayer!.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
    loadScript(`https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`);
  }
  if (GA_MEASUREMENT_ID && choice.analytics && !w.__bailamosGaLoaded) {
    w.__bailamosGaLoaded = true;
    gtag("js", new Date());
    gtag("config", GA_MEASUREMENT_ID, { anonymize_ip: true });
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`);
  }
  // A reservation confirmed before the visitor decided is counted now, after the consent update.
  flushPendingConversions(window as never);
}

// Withdrawing consent: remove Google's and Meta's cookies and reload, so no tracking script keeps running on the page.
function withdraw() {
  for (const name of trackingCookiesToDelete(document.cookie)) {
    for (const deletion of cookieDeletions(name, window.location.hostname)) document.cookie = deletion;
  }
  window.location.reload();
}

const TEXT = {
  de: {
    title: "Cookies & Datenschutz",
    intro: "Wir verwenden notwendige Speicherungen, damit die Website funktioniert. Mit Ihrer Einwilligung nutzen wir zusätzlich Google Analytics (Statistik) sowie Google Ads und das Meta Pixel (Marketing: Messung von Reservierungen aus unserer Werbung bei Google, Facebook und Instagram) über den Google Tag Manager. Daten können dabei in die USA übermittelt werden. Sie können Ihre Wahl jederzeit über „Cookie-Einstellungen“ im Fußbereich ändern.",
    privacy: "Datenschutzerklärung", privacyHref: "/datenschutz",
    acceptAll: "Alle akzeptieren", necessary: "Nur notwendige", settings: "Einstellungen", save: "Auswahl speichern",
    necessaryTitle: "Notwendig", necessaryText: "Speichert Ihre Cookie-Auswahl und hält die Reservierung technisch am Laufen.",
    analyticsTitle: "Statistik", analyticsText: "Google Analytics 4: anonyme Auswertung, wie die Website genutzt wird.",
    marketingTitle: "Marketing", marketingText: "Google Ads und Meta Pixel (Facebook/Instagram): messen, ob eine Reservierung über unsere Anzeige kam (Conversion), und speichern dafür die Klick-Kennung der Anzeige.",
    alwaysOn: "Immer aktiv",
  },
  en: {
    title: "Cookies & privacy",
    intro: "We use necessary storage so the website works. With your consent we also use Google Analytics (statistics) plus Google Ads and the Meta Pixel (marketing: measuring reservations that come from our ads on Google, Facebook and Instagram) via Google Tag Manager. Data may be transferred to the USA. You can change your choice at any time via “Cookie settings” in the footer.",
    privacy: "Privacy policy", privacyHref: "/en/datenschutz",
    acceptAll: "Accept all", necessary: "Necessary only", settings: "Settings", save: "Save selection",
    necessaryTitle: "Necessary", necessaryText: "Stores your cookie choice and keeps the reservation working.",
    analyticsTitle: "Statistics", analyticsText: "Google Analytics 4: anonymous analysis of how the website is used.",
    marketingTitle: "Marketing", marketingText: "Google Ads and Meta Pixel (Facebook/Instagram): measure whether a reservation came from our ad (conversion) and store the ad's click id for that.",
    alwaysOn: "Always on",
  },
};

// Both main buttons share one style: same size, colour and weight (no visual nudge towards "accept").
const MAIN_BUTTON = "min-h-11 flex-1 rounded-full border-2 border-[#efc67e] bg-[#efc67e] px-5 font-semibold text-[#10261e] hover:bg-[#f5d699] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function Analytics() {
  const trackingOn = Boolean(GA_MEASUREMENT_ID || GTM_CONTAINER_ID);
  const raw = useSyncExternalStore(subscribe, rawConsent, () => SERVER);
  const stored = useMemo(() => (raw === SERVER ? null : readConsent(storage())), [raw]);
  const [reopened, setReopened] = useState(false);
  // Private windows can block storage: then the choice holds for this page view and the banner stays closed.
  const [decided, setDecided] = useState(false);
  const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState<ConsentChoice>(ONLY_NECESSARY);
  const applied = useRef<ConsentChoice | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const open = trackingOn && raw !== SERVER && ((!stored && !decided) || reopened);

  // A stored choice (from an earlier visit) is applied on every page load.
  useEffect(() => {
    if (!trackingOn || !stored || applied.current) return;
    applied.current = { analytics: stored.analytics, marketing: stored.marketing };
    applyChoice(applied.current);
  }, [trackingOn, stored]);

  // "Cookie-Einstellungen" in the footer / privacy page reopens the banner with the current choice.
  useEffect(() => {
    const reopen = () => {
      setDraft(applied.current || ONLY_NECESSARY);
      setSettings(true);
      setReopened(true);
    };
    window.addEventListener(OPEN_CONSENT_EVENT, reopen);
    return () => window.removeEventListener(OPEN_CONSENT_EVENT, reopen);
  }, []);

  useEffect(() => { if (open) dialog.current?.focus(); }, [open, settings]);

  const decide = useCallback((choice: ConsentChoice) => {
    const before = applied.current;
    saveConsent(storage(), choice);
    applied.current = choice;
    setDecided(true);
    setReopened(false);
    setSettings(false);
    window.dispatchEvent(new Event(CHANGED_EVENT));
    // Anything allowed before and now taken back: Google/Meta may already have set cookies, so clean up.
    if (before && ((before.analytics && !choice.analytics) || (before.marketing && !choice.marketing))) withdraw();
    else applyChoice(choice);
  }, []);

  if (!open) return null;
  const t = TEXT[document.documentElement.lang === "en" ? "en" : "de"];

  return <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="false" aria-labelledby="consent-title" data-testid="consent-banner" className="fixed inset-x-3 bottom-3 z-50 mx-auto max-h-[85vh] max-w-xl overflow-y-auto rounded-2xl bg-[#10261e] p-5 text-sm text-white shadow-2xl outline-none sm:inset-x-4 sm:bottom-4">
    <h2 id="consent-title" className="text-base font-semibold">{t.title}</h2>
    <p className="mt-2 leading-6 text-white/85">{t.intro} <a href={t.privacyHref} className="underline">{t.privacy}</a></p>
    {settings && <fieldset className="mt-4 space-y-3">
      <legend className="sr-only">{t.settings}</legend>
      <div className="rounded-xl bg-white/5 p-3"><div className="flex items-center justify-between gap-3"><span className="font-semibold">{t.necessaryTitle}</span><span className="text-xs text-white/70">{t.alwaysOn}</span></div><p className="mt-1 text-white/70">{t.necessaryText}</p></div>
      <label className="flex cursor-pointer gap-3 rounded-xl bg-white/5 p-3"><input type="checkbox" name="analytics" checked={draft.analytics} onChange={(e) => setDraft({ ...draft, analytics: e.target.checked })} className="mt-1 h-5 w-5 shrink-0 accent-[#efc67e]" /><span><span className="font-semibold">{t.analyticsTitle}</span><span className="mt-1 block text-white/70">{t.analyticsText}</span></span></label>
      <label className="flex cursor-pointer gap-3 rounded-xl bg-white/5 p-3"><input type="checkbox" name="marketing" checked={draft.marketing} onChange={(e) => setDraft({ ...draft, marketing: e.target.checked })} className="mt-1 h-5 w-5 shrink-0 accent-[#efc67e]" /><span><span className="font-semibold">{t.marketingTitle}</span><span className="mt-1 block text-white/70">{t.marketingText}</span></span></label>
    </fieldset>}
    <div className="mt-4 flex flex-wrap gap-3">
      <button type="button" onClick={() => decide(ACCEPT_ALL)} className={MAIN_BUTTON}>{t.acceptAll}</button>
      <button type="button" onClick={() => decide(ONLY_NECESSARY)} className={MAIN_BUTTON}>{t.necessary}</button>
    </div>
    <div className="mt-3 text-center">
      {settings
        ? <button type="button" onClick={() => decide(draft)} className="min-h-11 rounded-full border border-white/40 px-5 font-semibold hover:bg-white/10">{t.save}</button>
        : <button type="button" onClick={() => { setDraft(applied.current || ONLY_NECESSARY); setSettings(true); }} className="min-h-11 px-3 underline underline-offset-4 hover:text-[#efc67e]">{t.settings}</button>}
    </div>
  </div>;
}
