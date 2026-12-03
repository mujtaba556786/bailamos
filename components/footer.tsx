import { CookieSettingsLink } from "./cookie-settings-link";

export function Footer({ lang = "de" }: { lang?: "de" | "en" }) {
  const isDe = lang === "de";
  const tagline = isDe ? "Mexikanische Küche · Cocktails · Waldcafé" : "Mexican kitchen · Cocktails · Waldcafé";

  return (
    <footer className="bg-[#09130f] px-5 py-12 sm:px-10">
      <div className="mx-auto max-w-7xl">
        <div className="mb-8 text-center">
          <a href={isDe ? "/events#newsletter" : "/en/events#newsletter"} className="text-sm text-white/70 underline hover:text-[#efc67e]">{isDe ? "Events und Angebote per E-Mail" : "Events and offers by email"}</a>
        </div>
        <div className="border-t border-[#c68a3b]/25 pt-8">
          {/* Legal Links */}
          <nav className="mb-6 flex flex-wrap items-center justify-center gap-4">
            <a href={isDe ? "/impressum" : "/en/impressum"} className="text-xs text-white/70 underline hover:text-[#efc67e] transition-colors">
              {isDe ? "Impressum" : "Legal Notice"}
            </a>
            <span className="text-white/60">·</span>
            <a href={isDe ? "/datenschutz" : "/en/datenschutz"} className="text-xs text-white/70 underline hover:text-[#efc67e] transition-colors">
              {isDe ? "Datenschutz" : "Privacy Policy"}
            </a>
            <span className="text-white/60">·</span>
            <a href={isDe ? "/agb" : "/en/agb"} className="text-xs text-white/70 underline hover:text-[#efc67e] transition-colors">
              {isDe ? "AGB" : "Terms & Conditions"}
            </a>
            <span className="text-white/60">·</span>
            <CookieSettingsLink label={isDe ? "Cookie-Einstellungen" : "Cookie settings"} className="text-xs text-white/70 underline hover:text-[#efc67e] transition-colors" />
          </nav>

          {/* Copyright + Tagline */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-white/70">
            <span>© 2026 Bailamos Waldcafé</span>
            <span>·</span>
            <span>{tagline}</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
