// Cookie consent (Consent Mode v2, basic mode), the reservation_success queue until consent, Google click-id
// carrying for the conversion linker, and the Christmas ad landing redirect. Run: npm run test:consent
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACCEPT_ALL, ONLY_NECESSARY, DEFAULT_CONSENT, CONSENT_STORAGE_KEY, LEGACY_CONSENT_KEY, CONSENT_MAX_AGE_MS, CONSENT_VERSION,
  consentModeState, tagsAllowed, readConsent, saveConsent, marketingAllowed, analyticsAllowed,
  googleCookiesToDelete, cookieDeletions, OPEN_CONSENT_EVENT,
} from "../lib/consent.ts";
import { trackReservationSuccess, flushPendingConversions, successfulReservationId } from "../lib/conversion-tracking.ts";
import { captureAttribution, decorateInternalLink, resetAttributionMemory, clickIdsFrom, currentClickIds, urlWithClickIds, currentAttribution, ATTRIBUTION_KEY } from "../lib/attribution-store.ts";
import { campaignRedirect } from "../lib/campaign-redirects.ts";

const NOW = Date.parse("2026-12-01T10:00:00Z");
const ID = "R-1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const GCLID = "Cj0KCQiA_test-GCLID_1234567890";

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), store };
}
const stored = (choice, at = NOW) => JSON.stringify({ v: CONSENT_VERSION, ...choice, at });

test("default: every Consent Mode v2 signal is denied and waits 500 ms for the stored choice", () => {
  assert.deepEqual(DEFAULT_CONSENT, { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied", wait_for_update: 500 });
});

test("consent update: marketing drives all three ad signals, statistics drives analytics_storage", () => {
  assert.deepEqual(consentModeState(ACCEPT_ALL), { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "granted" });
  assert.deepEqual(consentModeState(ONLY_NECESSARY), { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied" });
  assert.deepEqual(consentModeState({ analytics: true, marketing: false }), { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted" });
  assert.deepEqual(consentModeState({ analytics: false, marketing: true }), { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "denied" });
});

test("basic mode: Google scripts load only when something optional was allowed", () => {
  assert.equal(tagsAllowed(null), false, "no choice yet");
  assert.equal(tagsAllowed(ONLY_NECESSARY), false);
  assert.equal(tagsAllowed({ analytics: true, marketing: false }), true);
  assert.equal(tagsAllowed({ analytics: false, marketing: true }), true);
  assert.equal(tagsAllowed(ACCEPT_ALL), true);
});

test("save and read: the choice survives, the old analytics-only answer is dropped", () => {
  const storage = memoryStorage({ [LEGACY_CONSENT_KEY]: "granted" });
  assert.equal(readConsent(storage, NOW), null, "the old single Accept did not cover marketing: ask again");
  const saved = saveConsent(storage, { analytics: true, marketing: false }, NOW);
  assert.deepEqual(saved, { v: 2, analytics: true, marketing: false, at: NOW });
  assert.equal(storage.store.has(LEGACY_CONSENT_KEY), false);
  assert.deepEqual(readConsent(storage, NOW + 1000), saved);
  assert.equal(analyticsAllowed(storage, NOW), true);
  assert.equal(marketingAllowed(storage, NOW), false);
});

test("read: broken, tampered, future-dated, other-version or expired values make the banner ask again", () => {
  const cases = ["{broken", "null", "42", JSON.stringify({ v: 1, analytics: true, marketing: true, at: NOW }),
    JSON.stringify({ v: 2, analytics: "yes", marketing: true, at: NOW }), JSON.stringify({ v: 2, analytics: true, marketing: true }),
    stored(ACCEPT_ALL, NOW + 3_600_000), stored(ACCEPT_ALL, NOW - CONSENT_MAX_AGE_MS - 1)];
  for (const value of cases) assert.equal(readConsent(memoryStorage({ [CONSENT_STORAGE_KEY]: value }), NOW), null, value);
  assert.notEqual(readConsent(memoryStorage({ [CONSENT_STORAGE_KEY]: stored(ACCEPT_ALL, NOW - CONSENT_MAX_AGE_MS + 1000) }), NOW), null, "just under 12 months is still valid");
  assert.equal(readConsent(undefined, NOW), null);
  assert.equal(marketingAllowed(undefined), false);
});

test("storage that throws (private mode) never breaks the page", () => {
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  assert.equal(readConsent(blocked, NOW), null);
  assert.deepEqual(saveConsent(blocked, ACCEPT_ALL, NOW), { v: 2, analytics: true, marketing: true, at: NOW });
  assert.equal(saveConsent(undefined, ONLY_NECESSARY, NOW).marketing, false);
});

test("withdrawal: only Google's cookies are removed, on the host and the parent domain", () => {
  const names = googleCookiesToDelete("_ga=GA1.1; _ga_L8BXMK1RE8=GS1; _gcl_au=1.1; _gcl_aw=GCL.1; __Host-bailamos_admin=secret; other=1; _gid=x; FPID=y");
  assert.deepEqual(names, ["_ga", "_ga_L8BXMK1RE8", "_gcl_au", "_gcl_aw", "_gid", "FPID"]);
  assert.ok(!names.includes("__Host-bailamos_admin"), "the admin session cookie is never touched");
  assert.deepEqual(googleCookiesToDelete(""), []);
  const deletions = cookieDeletions("_ga", "www.bailamos-waldcafe.de");
  assert.equal(deletions[0], "_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/");
  assert.ok(deletions.includes("_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.bailamos-waldcafe.de"));
  assert.ok(deletions.includes("_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.www.bailamos-waldcafe.de"));
  assert.ok(!deletions.some((d) => d.endsWith("domain=.de")), "never the public suffix alone");
  assert.deepEqual(cookieDeletions("_ga", "localhost"), ["_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"]);
});

test("reservation_success: before consent it waits; after the consent update it is pushed once", () => {
  const win = {};
  assert.equal(trackReservationSuccess(successfulReservationId(true, { ok: true, reservation: { id: ID } }), win), true);
  assert.equal(win.dataLayer, undefined, "not in the dataLayer while no consent (GTM would replay it as denied)");
  assert.deepEqual(win.__bailamosPendingConversions, [ID]);
  assert.equal(trackReservationSuccess(ID, win), false, "same reservation again: ignored");
  win.dataLayer = [["consent", "update", consentModeState(ACCEPT_ALL)]];
  assert.equal(flushPendingConversions(win), 1);
  assert.deepEqual(win.dataLayer.at(-1), { event: "reservation_success", reservation_id: ID });
  assert.equal(win.dataLayer.length, 2, "pushed right after the consent update");
  assert.equal(flushPendingConversions(win), 0, "a second flush pushes nothing");
  assert.equal(trackReservationSuccess(ID, win), false);
  assert.equal(win.dataLayer.filter((e) => e.event === "reservation_success").length, 1, "exactly once");
});

test("reservation_success: with consent already given it is pushed immediately", () => {
  const win = {};
  flushPendingConversions(win);
  assert.equal(trackReservationSuccess(ID, win), true);
  assert.deepEqual(win.dataLayer, [{ event: "reservation_success", reservation_id: ID }]);
  assert.equal(flushPendingConversions(undefined), 0);
});

test("reservation_success: declined consent means it is never sent", () => {
  const win = {};
  trackReservationSuccess(ID, win);
  // "Nur notwendige": the banner never calls flushPendingConversions (applyChoice returns before GTM).
  assert.equal(win.dataLayer, undefined);
});

test("the banner flushes conversions only after the consent update and only when tags are allowed", () => {
  const source = readFileSync("components/analytics.tsx", "utf8");
  const apply = source.slice(source.indexOf("function applyChoice("), source.indexOf("function withdraw("));
  const update = apply.indexOf('gtag("consent", "update"');
  const early = apply.indexOf("if (!tagsAllowed(choice)) return;");
  const gtm = apply.indexOf("gtm.js?id=");
  const flush = apply.indexOf("flushPendingConversions(");
  assert.ok(update > 0 && update < early && early < gtm && gtm < flush, "update → stop if nothing allowed → GTM → flush");
  assert.ok(apply.indexOf("setConsentDefault()") < update, "default before update");
  const def = source.slice(source.indexOf("function setConsentDefault("), source.indexOf("function loadScript("));
  assert.match(def, /gtag\("consent", "default", DEFAULT_CONSENT\)/);
  // No Google script outside applyChoice (nothing loads before a choice).
  assert.equal((source.match(/googletagmanager\.com/g) || []).length, 2);
});

test("banner: both main buttons share one style, three choices, German and English, reopen event", () => {
  const source = readFileSync("components/analytics.tsx", "utf8");
  const buttons = [...source.matchAll(/onClick=\{\(\) => decide\((ACCEPT_ALL|ONLY_NECESSARY)\)\} className=\{(\w+)\}/g)];
  assert.equal(buttons.length, 2);
  assert.equal(buttons[0][2], buttons[1][2], "same class for Alle akzeptieren and Nur notwendige");
  for (const label of ["Alle akzeptieren", "Nur notwendige", "Einstellungen", "Accept all", "Necessary only", "Settings"]) assert.ok(source.includes(`"${label}"`), label);
  assert.doesNotMatch(source, /checked=\{true\}|defaultChecked/, "no pre-ticked boxes");
  assert.match(source, /addEventListener\(OPEN_CONSENT_EVENT/);
  const link = readFileSync("components/cookie-settings-link.tsx", "utf8");
  assert.match(link, /new Event\(OPEN_CONSENT_EVENT\)/);
  assert.equal(OPEN_CONSENT_EVENT, "bailamos:open-consent");
  const footer = readFileSync("components/footer.tsx", "utf8");
  assert.match(footer, /Cookie-Einstellungen/);
  assert.match(footer, /Cookie settings/);
});

test("privacy policy names GTM, GA4 and Google Ads with consent as legal basis and a withdrawal link", () => {
  for (const [file, basis] of [["app/datenschutz/page.tsx", /Art\. 6 Abs\. 1 lit\. a DSGVO und § 25 Abs\. 1 TDDDG/], ["app/en/datenschutz/page.tsx", /Art\. 6\(1\)\(a\) GDPR and § 25\(1\) TDDDG/]]) {
    const text = readFileSync(file, "utf8");
    for (const tool of ["Google Tag Manager", "Google Analytics 4", "Google Ads", "Data Privacy Framework", "CookieSettingsLink"]) assert.ok(text.includes(tool), `${file}: ${tool}`);
    assert.match(text, basis);
    assert.doesNotMatch(text, /mit Anonymisierung\)<\/li>|with anonymization\)<\/li>/, "old one-liner removed");
  }
});

beforeEach(() => resetAttributionMemory());
function fakeWindow(href, consent = null) {
  const storage = memoryStorage(consent ? { [CONSENT_STORAGE_KEY]: stored(consent) } : {});
  return { location: { href }, document: { referrer: "" }, localStorage: storage, store: storage.store };
}

test("gclid: valid click ids are read from the URL, junk is ignored", () => {
  assert.deepEqual(clickIdsFrom(`https://bailamos-waldcafe.de/?gclid=${GCLID}&utm_source=google`), { gclid: GCLID });
  assert.deepEqual(clickIdsFrom("https://bailamos-waldcafe.de/?gbraid=0AAAAA_abcdefgh&wbraid=Cj0wbraid_123"), { gbraid: "0AAAAA_abcdefgh", wbraid: "Cj0wbraid_123" });
  assert.deepEqual(clickIdsFrom("https://bailamos-waldcafe.de/?gclid=%3Cscript%3E"), {});
  assert.deepEqual(clickIdsFrom("https://bailamos-waldcafe.de/?gclid=short"), {});
  assert.deepEqual(clickIdsFrom("http://[bad"), {});
});

test("gclid: without marketing consent internal links carry it, so the conversion linker finds it after a later consent", () => {
  const win = fakeWindow(`https://bailamos-waldcafe.de/?gclid=${GCLID}`);
  captureAttribution(win, NOW);
  assert.deepEqual(currentClickIds(), { gclid: GCLID });
  const next = decorateInternalLink(win, "/reservieren");
  const url = new URL(next);
  assert.equal(url.searchParams.get("gclid"), GCLID);
  assert.equal(url.searchParams.get("bsrc"), "google_ads");
  // Next page (full reload: memory is gone) reads it back from the URL and keeps carrying it.
  resetAttributionMemory();
  const page2 = fakeWindow(next);
  captureAttribution(page2, NOW);
  assert.equal(new URL(decorateInternalLink(page2, "/menu")).searchParams.get("gclid"), GCLID);
  assert.equal(page2.store.size, 0, "nothing stored on the device");
  assert.equal(decorateInternalLink(page2, "/api/reservations"), "/api/reservations", "never sent to our API");
  assert.equal(decorateInternalLink(page2, "https://evil.example/"), "https://evil.example/", "never to other sites");
});

test("gclid: with marketing consent links stay clean; statistics-only consent still carries it", () => {
  const ok = fakeWindow(`https://bailamos-waldcafe.de/?gclid=${GCLID}`, ACCEPT_ALL);
  captureAttribution(ok, NOW);
  assert.equal(decorateInternalLink(ok, "/reservieren"), "/reservieren");
  assert.match(ok.store.get(ATTRIBUTION_KEY), /google_ads/, "source kept 30 days with marketing consent");
  assert.doesNotMatch(ok.store.get(ATTRIBUTION_KEY), new RegExp(GCLID), "the click id itself is never stored by us");
  resetAttributionMemory();
  const stats = fakeWindow(`https://bailamos-waldcafe.de/?gclid=${GCLID}`, { analytics: true, marketing: false });
  captureAttribution(stats, NOW);
  assert.match(decorateInternalLink(stats, "/reservieren"), /gclid=/);
  assert.equal(stats.store.has(ATTRIBUTION_KEY), false, "statistics consent does not allow storing the ad source");
});

test("gclid: on accepting marketing it is put back into the address bar if this page lost it", () => {
  captureAttribution(fakeWindow(`https://bailamos-waldcafe.de/?gclid=${GCLID}`), NOW);
  assert.equal(urlWithClickIds("https://bailamos-waldcafe.de/reservieren?bsrc=google_ads"), `https://bailamos-waldcafe.de/reservieren?bsrc=google_ads&gclid=${GCLID}`);
  assert.equal(urlWithClickIds(`https://bailamos-waldcafe.de/reservieren?gclid=${GCLID}`), `https://bailamos-waldcafe.de/reservieren?gclid=${GCLID}`, "already there");
  assert.equal(urlWithClickIds("not a url"), "not a url");
  resetAttributionMemory();
  assert.equal(urlWithClickIds("https://bailamos-waldcafe.de/reservieren"), "https://bailamos-waldcafe.de/reservieren", "no ad click: unchanged");
  // A direct visit without click id gets clean links.
  const direct = fakeWindow("https://bailamos-waldcafe.de/");
  captureAttribution(direct, NOW);
  assert.equal(decorateInternalLink(direct, "/reservieren"), "/reservieren");
  assert.deepEqual(currentAttribution(direct, NOW), { source: "direct", campaign: null, medium: null });
});

test("Christmas ad path redirects to the reservation form and keeps gclid/utm", () => {
  assert.equal(campaignRedirect("/reservieren/weihnachten", ""), "/reservieren");
  assert.equal(campaignRedirect("/reservieren/weihnachten/", `?gclid=${GCLID}&utm_campaign=xmas`), `/reservieren?gclid=${GCLID}&utm_campaign=xmas`);
  assert.equal(campaignRedirect("/Reservieren/Weihnachten", "utm_source=google"), "/reservieren?utm_source=google");
  assert.equal(campaignRedirect("/en/reservieren/weihnachten", ""), "/en/reservieren");
  assert.equal(campaignRedirect("/reservieren/christmas", ""), "/reservieren");
  assert.equal(campaignRedirect("/reservieren", ""), null);
  assert.equal(campaignRedirect("/reservieren/other", ""), null);
  assert.equal(campaignRedirect("//evil.example/reservieren/weihnachten", ""), null, "never an open redirect");
  const middleware = readFileSync("middleware.ts", "utf8");
  assert.match(middleware, /campaignRedirect\(request\.nextUrl\.pathname,request\.nextUrl\.search\)/);
  assert.match(middleware, /NextResponse\.redirect\(new URL\(campaign,request\.url\),302\)/, "temporary, so a landing page can replace it later");
});

test("phone: landline everywhere, WhatsApp keeps the mobile number", async () => {
  const restaurant = JSON.parse(readFileSync("data/restaurant.json", "utf8"));
  assert.equal(restaurant.contact.phone, "+49 3381 2181443");
  assert.equal(restaurant.contact.whatsapp, "+491796881793");
  const { RESTAURANT_PHONE } = await import("../lib/reservation-mail.ts");
  assert.equal(RESTAURANT_PHONE, "+49 3381 2181443");
  const card = readFileSync("components/story-info-card.tsx", "utf8");
  assert.match(card, /whatsappHref\(whatsapp\)/);
  assert.doesNotMatch(card, /whatsappHref\(phone\)/);
  for (const file of ["app/page.tsx", "components/reservation-info.tsx", "app/datenschutz/page.tsx", "app/impressum/page.tsx"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /179\s?68|173\s?86/, `${file}: no old mobile numbers hard-coded`);
  }
});

test("edge cases: no browser window, broken links, storage that throws", () => {
  assert.equal(trackReservationSuccess(ID), false, "server rendering: no window");
  assert.equal(flushPendingConversions(), 0);
  assert.equal(trackReservationSuccess(null, {}), false);
  captureAttribution(fakeWindow(`https://bailamos-waldcafe.de/?gclid=${GCLID}`), NOW);
  assert.equal(decorateInternalLink(fakeWindow("https://bailamos-waldcafe.de/"), "http://[bad"), "http://[bad");
  const throwing = { location: { href: "https://bailamos-waldcafe.de/" }, document: { referrer: "" }, localStorage: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() {} } };
  assert.match(decorateInternalLink(throwing, "/menu"), /gclid=/, "blocked storage counts as no consent");
  // A later ad click replaces the earlier click id; a page without one keeps it.
  const other = "Cj0KCQiA_second-click_99999";
  captureAttribution(fakeWindow(`https://bailamos-waldcafe.de/?gclid=${other}`), NOW);
  captureAttribution(fakeWindow("https://bailamos-waldcafe.de/menu"), NOW);
  assert.deepEqual(currentClickIds(), { gclid: other });
  assert.equal(campaignRedirect("/reservieren/weihnachten", "?"), "/reservieren");
  assert.equal(campaignRedirect("/", ""), null);
});
