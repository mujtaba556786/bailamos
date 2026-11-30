// Fixed bottom bar for phones and tablets (hidden from lg up, where the header shows all links). Four plain links, no JavaScript.
import { CalendarDays, MapPin, Phone, UtensilsCrossed } from "lucide-react";
import { quickNavItems, type QuickNavItem } from "../lib/quick-nav";
import type { Locale } from "../lib/i18n";

const icons: Record<QuickNavItem["key"], typeof MapPin> = { menu: UtensilsCrossed, contact: Phone, directions: MapPin, reserve: CalendarDays };

export function MobileQuickNav({ locale }: { locale: Locale }) {
  return (
    <nav aria-label={locale === "en" ? "Quick links" : "Schnellzugriff"} className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#09130f]/95 px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 backdrop-blur lg:hidden">
      <ul className="grid grid-cols-4 gap-1">
        {quickNavItems(locale).map((item) => {
          const Icon = icons[item.key];
          const reserve = item.key === "reserve";
          return (
            <li key={item.key}>
              <a href={item.href} {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold leading-tight ${reserve ? "bg-[#a52520] text-white" : "text-white/80"}`}>
                <Icon size={18} aria-hidden="true" />
                <span>{item.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
