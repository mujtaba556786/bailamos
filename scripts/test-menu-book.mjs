// Menu book (/speisekarte-buch): page data, image/PDF files, links from /menu, the homepage and the sitemap.
// Run: npm run test:menu-book
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync, existsSync } from "node:fs";
import {
  CHAPTERS, MENU_BOOK_BASE, MENU_BOOK_PAGES, MENU_BOOK_PDF, MENU_BOOK_SPREADS, MENU_BOOK_VERSION, PAGE_TITLES,
  clampPage, pageAlt, pageFromHash, pageLabel, pageSrc, pageSrcSet, spreadOf, spreadPages, visibleChapters,
} from "../lib/menu-book.ts";

test("every page has a title, and the chapters start on real pages in order", () => {
  assert.equal(PAGE_TITLES.length, MENU_BOOK_PAGES);
  for (const t of PAGE_TITLES) assert.ok(t.de && t.en);
  let previous = 0;
  for (const c of CHAPTERS) { assert.ok(c.page > previous && c.page <= MENU_BOOK_PAGES, c.title.de); previous = c.page; }
  assert.equal(CHAPTERS[0].page, 1);
  assert.equal(MENU_BOOK_SPREADS, 7);
});

test("image paths, srcset and alt texts (German and English)", () => {
  assert.equal(pageSrc(7, "s"), `/speisekarte-buch/${MENU_BOOK_VERSION}/seite-07-s.webp`);
  assert.equal(pageSrc(14, "l"), `${MENU_BOOK_BASE}/seite-14-l.webp`);
  assert.equal(pageSrcSet(3), `${MENU_BOOK_BASE}/seite-03-s.webp 760w, ${MENU_BOOK_BASE}/seite-03-l.webp 1240w`);
  assert.equal(pageAlt(7, "de"), "Speisekarte Seite 7 von 14: Steaks");
  assert.equal(pageAlt(7, "en"), "Menu page 7 of 14: Steaks");
  assert.equal(pageSrc(99, "s"), pageSrc(14, "s"), "out of range is clamped");
  assert.equal(clampPage(0), 1);
  assert.equal(clampPage(NaN), 1);
  assert.equal(clampPage(3.4), 3);
});

test("spreads: two pages side by side, page → spread and back", () => {
  assert.deepEqual(spreadPages(0), [1, 2]);
  assert.deepEqual(spreadPages(6), [13, 14]);
  assert.deepEqual(spreadPages(-3), [1, 2]);
  assert.deepEqual(spreadPages(42), [13, 14]);
  assert.deepEqual(spreadPages(NaN), [1, 2]);
  assert.equal(spreadOf(1), 0);
  assert.equal(spreadOf(2), 0);
  assert.equal(spreadOf(7), 3);
  assert.equal(spreadOf(14), 6);
});

test("chapter buttons light up for the visible pages; page counter text", () => {
  const names = (first, last) => visibleChapters(first, last).map((i) => CHAPTERS[i].title.de);
  assert.deepEqual(names(1, 2), ["Suppen & Salate", "Vorspeisen"]);
  assert.deepEqual(names(5, 6), ["Spezialitäten"]);
  assert.deepEqual(names(7, 8), ["Steaks", "Tacos Spezial"]);
  assert.deepEqual(names(14, 14), ["Desserts"]);
  assert.equal(pageLabel(7, 7, "de"), "Seite 7 von 14");
  assert.equal(pageLabel(7, 8, "de"), "Seiten 7–8 von 14");
  assert.equal(pageLabel(7, 7, "en"), "Page 7 of 14");
  assert.equal(pageLabel(1, 2, "en"), "Pages 1–2 of 14");
});

test("#seite-N opens a page (QR codes); anything else is ignored", () => {
  assert.equal(pageFromHash("#seite-7"), 7);
  assert.equal(pageFromHash("#seite-14"), 14);
  for (const bad of ["", "#seite-0", "#seite-15", "#seite-x", "#page-3", "#seite-7<script>", "seite-7"]) assert.equal(pageFromHash(bad), null, bad);
});

test("all image files exist in both sizes, small enough for phones; the download PDF is compact", () => {
  for (let p = 1; p <= MENU_BOOK_PAGES; p++) for (const size of ["s", "l"]) {
    const file = `public${pageSrc(p, size)}`;
    assert.ok(existsSync(file), file);
    const kb = statSync(file).size / 1024;
    assert.ok(kb > 20 && kb < (size === "s" ? 220 : 420), `${file}: ${Math.round(kb)} KB`);
  }
  const pdf = `public${MENU_BOOK_PDF}`;
  const bytes = readFileSync(pdf);
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  assert.ok(bytes.length < 8 * 1024 * 1024, "under 8 MB");
  assert.equal((bytes.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length, MENU_BOOK_PAGES);
});

test("linked from /menu (under the heading), the homepage and the sitemap; English page exists", () => {
  const menu = readFileSync("app/menu/page.tsx", "utf8");
  assert.match(menu, /href=\{withLocale\("\/speisekarte-buch",locale\)\}/);
  assert.ok(menu.indexOf("/speisekarte-buch") > menu.indexOf("{copy.intro}") && menu.indexOf("/speisekarte-buch") < menu.indexOf("</section>"), "right under the intro");
  assert.match(readFileSync("app/page.tsx", "utf8"), /withLocale\("\/speisekarte-buch",locale\)/);
  assert.match(readFileSync("app/sitemap.ts", "utf8"), /de: "\/speisekarte-buch", en: "\/en\/speisekarte-buch"/);
  assert.match(readFileSync("app/en/speisekarte-buch/page.tsx", "utf8"), /MenuBookContent locale="en"/);
});

test("viewer: no raw HTML injection, download link points at the PDF, text menu stays reachable", () => {
  const viewer = readFileSync("components/menu-book.tsx", "utf8");
  assert.doesNotMatch(viewer, /dangerouslySetInnerHTML|innerHTML/);
  assert.match(viewer, /href=\{MENU_BOOK_PDF\} download/);
  assert.match(viewer, /prefers-reduced-motion/);
  const page = readFileSync("app/speisekarte-buch/page.tsx", "utf8");
  assert.match(page, /withLocale\("\/menu", locale\)/);
  assert.match(page, /localeAlternates\("\/speisekarte-buch", "\/en\/speisekarte-buch", locale\)/);
});
