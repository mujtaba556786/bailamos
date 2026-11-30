// The four buttons of the mobile bottom bar. Pure data so the links can be tested without React.
// Routes come from withLocale; Kontakt points to the homepage contact section from every page; the Anfahrt link opens Google Maps directly.
import { withLocale, type Locale } from "./i18n.ts";

export const MAPS_URL = "https://www.google.com/maps/place/Bailamos+waldcafe,+Anton-Saefkow-Allee+2A,+14772+Brandenburg+an+der+Havel/data=!4m2!3m1!1s0x47a8c7c09f4c78a7:0x872b91c99ffea206";

export type QuickNavItem = { key: "menu" | "contact" | "directions" | "reserve"; label: string; href: string; external: boolean };

export function quickNavItems(locale: Locale): QuickNavItem[] {
  const de = locale !== "en";
  return [
    { key: "menu", label: de ? "Speisekarte" : "Menu", href: withLocale("/menu", locale), external: false },
    { key: "contact", label: de ? "Kontakt" : "Contact", href: withLocale("/#contact", locale), external: false },
    { key: "directions", label: de ? "Anfahrt" : "Directions", href: MAPS_URL, external: true },
    { key: "reserve", label: de ? "Reservieren" : "Book", href: withLocale("/reservieren", locale), external: false },
  ];
}
