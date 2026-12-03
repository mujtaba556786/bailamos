import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { SiteHeader } from "../../components/site-header";
import { MobileQuickNav } from "../../components/mobile-quick-nav";
import { Footer } from "../../components/footer";
import { MenuBook } from "../../components/menu-book";
import { localeAlternates } from "../../lib/seo";
import { brandTitle } from "../../lib/page-title";
import { withLocale, type Locale } from "../../lib/i18n";

// The printed menu to leaf through. The text menu (/menu) stays the main menu for search engines.
export const COPY = {
  de: { title: "Speisekarte zum Blättern", description: "Die Bailamos Speisekarte wie am Tisch: blättern, vergrößern oder als PDF herunterladen.", lead: "Blättern Sie wie in der Karte am Tisch. Tippen Sie auf eine Seite, um sie zu vergrößern.", textMenu: "Alle Gerichte als Text mit Fotos" },
  en: { title: "Menu to leaf through", description: "The Bailamos menu as at the table: leaf through, zoom in or download it as a PDF.", lead: "Leaf through it like the menu at the table. Tap a page to zoom in.", textMenu: "All dishes as text with photos" },
} as const;

export function bookMetadata(locale: Locale): Metadata {
  const c = COPY[locale], title = brandTitle(c.title);
  return {
    title: { absolute: title },
    description: c.description,
    alternates: localeAlternates("/speisekarte-buch", "/en/speisekarte-buch", locale),
    openGraph: { title, description: c.description, url: locale === "en" ? "/en/speisekarte-buch" : "/speisekarte-buch", locale: locale === "en" ? "en_GB" : "de_DE", siteName: "Bailamos Waldcafé", images: [{ url: "/speisekarte-buch/v1/seite-01-l.webp", width: 1240, height: 1754 }] },
  };
}

export const metadata: Metadata = bookMetadata("de");

export function MenuBookContent({ locale }: { locale: Locale }) {
  const c = COPY[locale];
  return <>
    <main className="min-h-screen bg-[radial-gradient(120%_80%_at_50%_0%,#1d3a2e_0%,#0b1a14_60%)] pb-24 text-[#f8edda] lg:pb-12">
      <SiteHeader active="Speisekarte" locale={locale} />
      <MobileQuickNav locale={locale} />
      <section className="px-5 pb-6 pt-12 text-center sm:px-10">
        <h1 className="font-display text-5xl sm:text-6xl">{c.title}</h1>
        <p className="mx-auto mt-4 max-w-2xl text-[#f8edda]/70">{c.lead}</p>
      </section>
      <MenuBook locale={locale} />
      <p className="mt-6 text-center"><a href={withLocale("/menu", locale)} className="inline-flex items-center gap-2 text-sm font-semibold text-[#efc67e] underline underline-offset-4">{c.textMenu} <ArrowRight size={15} /></a></p>
    </main>
    <Footer lang={locale} />
  </>;
}

export default function MenuBookPage() { return <MenuBookContent locale="de" />; }
