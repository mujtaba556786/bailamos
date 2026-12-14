// Ad landing paths that point at the reservation form. Google Ads (Christmas campaign) links to
// /reservieren/weihnachten; the form lives at /reservieren. The query string is kept, so gclid/utm_* still reach
// the page (Google's conversion linker and our first-party source detection read them there).
const CAMPAIGN_PATHS: Record<string, string> = {
  '/reservieren/weihnachten': '/reservieren',
  '/en/reservieren/weihnachten': '/en/reservieren',
  '/reservieren/christmas': '/reservieren',
  '/en/reservieren/christmas': '/en/reservieren',
};

// The redirect target (path + original query), or null when the path is not a campaign path.
export function campaignRedirect(pathname: string, search: string): string | null {
  const path = (pathname.replace(/\/+$/, '') || '/').toLowerCase();
  const target = CAMPAIGN_PATHS[path];
  if (!target) return null;
  const query = search.startsWith('?') ? search.slice(1) : search;
  return query ? `${target}?${query}` : target;
}

// Old or guessed addresses that should always land on the real page (permanent, for Google and bookmarks).
// German guests and the old Jimdo site use "/speisekarte"; the menu lives at /menu.
const ALIAS_PATHS: Record<string, string> = {
  '/speisekarte': '/menu',
  '/en/speisekarte': '/en/menu',
};

export function aliasRedirect(pathname: string, search: string): string | null {
  const path = (pathname.replace(/\/+$/, '') || '/').toLowerCase();
  const target = ALIAS_PATHS[path];
  if (!target) return null;
  const query = search.startsWith('?') ? search.slice(1) : search;
  return query ? `${target}?${query}` : target;
}
