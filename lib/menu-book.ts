// The printed menu as a book to leaf through (/speisekarte-buch). The page images and the download PDF are
// static files in public/speisekarte-buch/<version>/, made from the print PDF by scripts/build-menu-book.py.
// A new menu PDF: run the script with a new version folder, change MENU_BOOK_VERSION, deploy.
import type { Locale } from './i18n';

export const MENU_BOOK_VERSION = 'v1';
export const MENU_BOOK_PAGES = 14;
export const MENU_BOOK_BASE = `/speisekarte-buch/${MENU_BOOK_VERSION}`;
export const MENU_BOOK_PDF = `${MENU_BOOK_BASE}/bailamos-speisekarte.pdf`;
export const MENU_BOOK_PDF_SIZE = '4,7 MB';
export const MENU_BOOK_SPREADS = Math.ceil(MENU_BOOK_PAGES / 2);
export type PageSize = 's' | 'l';
type Text = { de: string; en: string };

// What each printed page shows (alt text for screen readers and the page label).
export const PAGE_TITLES: Text[] = [
  { de: 'Suppen und Salate', en: 'Soups and salads' },
  { de: 'Vorspeisen', en: 'Starters' },
  { de: 'Tacos und Quesadillas', en: 'Tacos and quesadillas' },
  { de: 'Enchiladas und Burritos', en: 'Enchiladas and burritos' },
  { de: 'Spezialitäten des Hauses', en: 'House specialities' },
  { de: 'Spezialitäten des Hauses', en: 'House specialities' },
  { de: 'Steaks', en: 'Steaks' },
  { de: 'Grillplatte und Tacos Spezial', en: 'Grill platter and special tacos' },
  { de: 'Fajitas', en: 'Fajitas' },
  { de: 'Fisch', en: 'Fish' },
  { de: 'Pasta und Burger', en: 'Pasta and burgers' },
  { de: 'Vegane Spezialitäten und Patatas', en: 'Vegan specialities and patatas' },
  { de: 'Für unsere kleinen Gäste und Beilagen', en: 'For our young guests and sides' },
  { de: 'Desserts, Allergene und Zusatzstoffe', en: 'Desserts, allergens and additives' },
];

// Jump buttons under the book: chapter name and the page it starts on.
export const CHAPTERS: Array<{ title: Text; page: number }> = [
  { title: { de: 'Suppen & Salate', en: 'Soups & salads' }, page: 1 },
  { title: { de: 'Vorspeisen', en: 'Starters' }, page: 2 },
  { title: { de: 'Tacos', en: 'Tacos' }, page: 3 },
  { title: { de: 'Enchiladas', en: 'Enchiladas' }, page: 4 },
  { title: { de: 'Spezialitäten', en: 'Specialities' }, page: 5 },
  { title: { de: 'Steaks', en: 'Steaks' }, page: 7 },
  { title: { de: 'Tacos Spezial', en: 'Special tacos' }, page: 8 },
  { title: { de: 'Fajitas', en: 'Fajitas' }, page: 9 },
  { title: { de: 'Fisch', en: 'Fish' }, page: 10 },
  { title: { de: 'Pasta & Burger', en: 'Pasta & burgers' }, page: 11 },
  { title: { de: 'Vegan', en: 'Vegan' }, page: 12 },
  { title: { de: 'Kinder & Beilagen', en: 'Kids & sides' }, page: 13 },
  { title: { de: 'Desserts', en: 'Desserts' }, page: 14 },
];

export function clampPage(page: number): number {
  return Number.isFinite(page) ? Math.min(MENU_BOOK_PAGES, Math.max(1, Math.round(page))) : 1;
}

export function pageSrc(page: number, size: PageSize): string {
  return `${MENU_BOOK_BASE}/seite-${String(clampPage(page)).padStart(2, '0')}-${size}.webp`;
}

export function pageSrcSet(page: number): string {
  return `${pageSrc(page, 's')} 760w, ${pageSrc(page, 'l')} 1240w`;
}

export function pageAlt(page: number, locale: Locale): string {
  const p = clampPage(page);
  const title = PAGE_TITLES[p - 1][locale];
  return locale === 'en' ? `Menu page ${p} of ${MENU_BOOK_PAGES}: ${title}` : `Speisekarte Seite ${p} von ${MENU_BOOK_PAGES}: ${title}`;
}

// Desktop shows two pages side by side: spread 0 = pages 1+2, spread 1 = pages 3+4, …
export function spreadOf(page: number): number {
  return Math.floor((clampPage(page) - 1) / 2);
}

export function spreadPages(spread: number): [number, number | null] {
  const s = Math.min(MENU_BOOK_SPREADS - 1, Math.max(0, Math.round(spread) || 0));
  const left = 2 * s + 1;
  return [left, left + 1 <= MENU_BOOK_PAGES ? left + 1 : null];
}

// Indexes of the chapters visible on pages first..last (for highlighting the jump buttons).
export function visibleChapters(first: number, last: number): number[] {
  return CHAPTERS.flatMap((chapter, i) => {
    const end = (CHAPTERS[i + 1]?.page ?? MENU_BOOK_PAGES + 1) - 1;
    return chapter.page <= last && end >= first ? [i] : [];
  });
}

export function pageLabel(first: number, last: number, locale: Locale): string {
  if (first === last) return locale === 'en' ? `Page ${first} of ${MENU_BOOK_PAGES}` : `Seite ${first} von ${MENU_BOOK_PAGES}`;
  return locale === 'en' ? `Pages ${first}–${last} of ${MENU_BOOK_PAGES}` : `Seiten ${first}–${last} von ${MENU_BOOK_PAGES}`;
}

// A page number from the address (#seite-7), so a QR code or a shared link can open a chapter directly.
export function pageFromHash(hash: string): number | null {
  const match = /^#seite-(\d{1,2})$/.exec(hash || '');
  if (!match) return null;
  const page = Number(match[1]);
  return page >= 1 && page <= MENU_BOOK_PAGES ? page : null;
}
