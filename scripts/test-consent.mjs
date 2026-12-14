// Cookie consent (Consent Mode v2, basic mode), the reservation_success queue until consent, Google click-id
// carrying for the conversion linker, and the Christmas ad landing redirect. Run: npm run test:consent
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACCEPT_ALL, ONLY_NECESSARY, DEFAULT_CONSENT, CONSENT_STORAGE_KEY, LEGACY_CONSENT_KEY, CONSENT_MAX_AGE_MS, CONSENT_VERSION,
  consentModeState, tagsAllowed, readConsent, saveConsent, marketingAllowed, analyticsAllowed,
  trackingCookiesToDelete, cookieDeletions, OPEN_CONSENT_EVENT,
} from "../lib/consent.ts";
import { trackReservationSuccess, flushPendingConversions, successfulReservationId, cleanGuests, reservationEvent, TRACKED_STORAGE_KEY } from "../lib/conversion-tracking.ts";
import { captureAttribution, decorateInternalLink, resetAttributionMemory, clickIdsFrom, currentClickIds, urlWithClickIds, currentAttribution, ATTRIBUTION_KEY } from "../lib/attribution-store.ts";
import { aliasRedirect, campaignRedirect } from "../lib/campaign-redirects.ts";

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
  const names = trackingCookiesToDelete("_ga=GA1.1; _ga_L8BXMK1RE8=GS1; _gcl_au=1.1; _gcl_aw=GCL.1; __Host-bailamos_admin=secret; other=1; _gid=x; FPID=y; _fbp=fb.1; _fbc=fb.1.x");
  assert.deepEqual(names, ["_ga", "_ga_L8BXMK1RE8", "_gcl_au", "_gcl_aw", "_gid", "FPID", "_fbp", "_fbc"]);
  assert.ok(!names.includes("__Host-bailamos_admin"), "the admin session cookie is never touched");
  assert.deepEqual(trackingCookiesToDelete(""), []);
  const deletions = cookieDeletions("_ga", "www.bailamos-waldcafe.de");
  assert.equal(deletions[0], "_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/");
  assert.ok(deletions.includes("_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.bailamos-waldcafe.de"));
  assert.ok(deletions.includes("_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.www.bailamos-waldcafe.de"));
  assert.ok(!deletions.some((d) => d.endsWith("domain=.de")), "never the public suffix alone");
  assert.deepEqual(cookieDeletions("_ga", "localhost"), ["_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"]);
});

test("reservation_success: before consent it waits; after the consent update it is pushed once", () => {
  const win = {};
  assert.equal(trackReservationSuccess(successfulReservationId(true, { ok: true, reservation: { id: ID } }), 4, win), true);
  assert.equal(win.dataLayer, undefined, "not in the dataLayer while no consent (GTM would replay it as denied)");
  assert.deepEqual(win.__bailamosPendingConversions, [{ id: ID, guests: 4 }]);
  assert.equal(trackReservationSuccess(ID, 4, win), false, "same reservation again: ignored");
  win.dataLayer = [["consent", "update", consentModeState(ACCEPT_ALL)]];
  assert.equal(flushPendingConversions(win), 1);
  assert.deepEqual(win.dataLayer.at(-1), { event: "reservation_success", reservation_id: ID, guests: 4, value: 1, currency: "EUR" });
  assert.equal(win.dataLayer.length, 2, "pushed right after the consent update");
  assert.equal(flushPendingConversions(win), 0, "a second flush pushes nothing");
  assert.equal(trackReservationSuccess(ID, 4, win), false);
  assert.equal(win.dataLayer.filter((e) => e.event === "reservation_success").length, 1, "exactly once");
});

test("reservation_success: with consent already given it is pushed immediately", () => {
  const win = {};
  flushPendingConversions(win);
  assert.equal(trackReservationSuccess(ID, 4, win), true);
  assert.deepEqual(win.dataLayer, [{ event: "reservation_success", reservation_id: ID, guests: 4, value: 1, currency: "EUR" }]);
  assert.equal(flushPendingConversions(undefined), 0);
});

test("reservation_success: declined consent means it is never sent", () => {
  const win = {};
  trackReservationSuccess(ID, 4, win);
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
  assert.equal(aliasRedirect("/speisekarte", ""), "/menu");
  assert.equal(aliasRedirect("/Speisekarte/", "?utm_source=google"), "/menu?utm_source=google");
  assert.equal(aliasRedirect("/en/speisekarte", ""), "/en/menu");
  assert.equal(aliasRedirect("/speisekarte-buch", ""), null, "the menu book page is a real page and stays");
  assert.equal(aliasRedirect("/menu", ""), null);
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
  assert.equal(trackReservationSuccess(null, 2, {}), false);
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

test("event payload: only allowlisted, validated fields (guests 1–100, value 1, EUR)", () => {
  assert.deepEqual(reservationEvent(ID, 6), { event: "reservation_success", reservation_id: ID, guests: 6, value: 1, currency: "EUR" });
  assert.deepEqual(reservationEvent(ID, null), { event: "reservation_success", reservation_id: ID, value: 1, currency: "EUR" }, "invalid guests are left out");
  for (const ok of [1, 24, 100, "8"]) assert.equal(cleanGuests(ok), Number(ok));
  for (const bad of [0, -1, 101, 2.5, NaN, "2a", "<script>alert(1)</script>", "1e2", null, undefined, {}, [3], true]) assert.equal(cleanGuests(bad), null, String(bad));
  const win = { __bailamosTagsReady: true };
  trackReservationSuccess(ID, "<img src=x onerror=alert(1)>", win);
  assert.deepEqual(win.dataLayer, [{ event: "reservation_success", reservation_id: ID, value: 1, currency: "EUR" }], "nothing from the page ends up in the dataLayer unvalidated");
  assert.equal(trackReservationSuccess("R-<script>", 2, { __bailamosTagsReady: true }), false);
});

test("dedupe across reload / back: after consent the id is remembered for the tab (sessionStorage)", () => {
  const session = memoryStorage();
  const first = { __bailamosTagsReady: true, sessionStorage: session };
  assert.equal(trackReservationSuccess(ID, 2, first), true);
  assert.deepEqual(JSON.parse(session.store.get(TRACKED_STORAGE_KEY)), [ID]);
  // Reload: a new page (fresh memory) in the same tab, e.g. the success response handled again.
  const reloaded = { __bailamosTagsReady: true, sessionStorage: session };
  assert.equal(trackReservationSuccess(ID, 2, reloaded), false, "same reservation_id after reload: not pushed");
  assert.equal(reloaded.dataLayer, undefined);
  // Pending (before consent) + already sent in this tab: flushing skips it.
  const back = { sessionStorage: session, __bailamosPendingConversions: [{ id: ID, guests: 2 }] };
  assert.equal(flushPendingConversions(back), 0);
  assert.equal(back.dataLayer, undefined);
  // Another reservation still counts; the list keeps at most 20 ids; junk in storage is ignored.
  const other = "R-00000000-0000-4000-8000-000000000002";
  assert.equal(trackReservationSuccess(other, 3, { __bailamosTagsReady: true, sessionStorage: session }), true);
  for (let i = 0; i < 30; i++) trackReservationSuccess(`R-00000000-0000-4000-8000-${String(100 + i).padStart(12, "0")}`, 2, { __bailamosTagsReady: true, sessionStorage: session });
  assert.equal(JSON.parse(session.store.get(TRACKED_STORAGE_KEY)).length, 20);
  session.store.set(TRACKED_STORAGE_KEY, '["<script>", 5, null]');
  assert.equal(trackReservationSuccess(ID, 2, { __bailamosTagsReady: true, sessionStorage: session }), true, "invalid stored values are dropped");
  session.store.set(TRACKED_STORAGE_KEY, "{broken");
  assert.equal(trackReservationSuccess(other, 2, { __bailamosTagsReady: true, sessionStorage: memoryStorage({ [TRACKED_STORAGE_KEY]: "{broken" }) }), true);
});

test("before consent nothing is written to sessionStorage; blocked storage still dedupes in memory", () => {
  const session = memoryStorage();
  const win = { sessionStorage: session };
  trackReservationSuccess(ID, 2, win);
  assert.equal(session.store.size, 0, "no device storage without consent (§ 25 TDDDG)");
  flushPendingConversions(win);
  assert.equal(win.dataLayer.length, 1);
  assert.ok(session.store.has(TRACKED_STORAGE_KEY), "remembered only once consent was given");
  const blocked = { __bailamosTagsReady: true, sessionStorage: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } } };
  assert.equal(trackReservationSuccess(ID, 2, blocked), true);
  assert.equal(trackReservationSuccess(ID, 2, blocked), false);
  assert.equal(blocked.dataLayer.length, 1);
});

test("fbclid (Meta) is carried like gclid before consent, never to our API", () => {
  const FBCLID = "IwAR2xYz_abc-DEF1234567890";
  const win = fakeWindow(`https://bailamos-waldcafe.de/?fbclid=${FBCLID}`);
  captureAttribution(win, NOW);
  assert.deepEqual(currentClickIds(), { fbclid: FBCLID });
  const next = new URL(decorateInternalLink(win, "/reservieren"));
  assert.equal(next.searchParams.get("fbclid"), FBCLID);
  assert.equal(next.searchParams.get("bsrc"), "facebook");
  assert.equal(decorateInternalLink(win, "/api/reservations"), "/api/reservations");
  assert.match(urlWithClickIds("https://bailamos-waldcafe.de/reservieren"), new RegExp(`fbclid=${FBCLID}`));
  assert.deepEqual(clickIdsFrom(`https://bailamos-waldcafe.de/?fbclid=${"a".repeat(501)}`), {}, "over-long values are dropped");
});

test("privacy texts and banner name the Meta Pixel; CSP allows Google's Ads hosts and Meta", () => {
  for (const file of ["app/datenschutz/page.tsx", "app/en/datenschutz/page.tsx"]) {
    const text = readFileSync(file, "utf8");
    for (const word of ["Meta Pixel", "Meta Platforms Ireland Limited", "_fbp", "Art. 26", "fbclid"]) assert.ok(text.includes(word), `${file}: ${word}`);
  }
  const banner = readFileSync("components/analytics.tsx", "utf8");
  assert.match(banner, /Google Ads und Meta Pixel/);
  assert.match(banner, /Google Ads and Meta Pixel/);
  const csp = readFileSync("middleware.ts", "utf8");
  for (const host of ["https://www.googletagmanager.com", "https://*.google-analytics.com", "https://www.googleadservices.com", "https://connect.facebook.net", "https://www.facebook.com", "https://www.google.de", "https://pagead2.googlesyndication.com"]) assert.ok(csp.includes(host), host);
});
