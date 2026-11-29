// Info card beside the homepage intro: opening hours, address, phone and WhatsApp, feature chips and two buttons.
// All facts come from the operations config (restaurant.json); the labels are bilingual via L().
import { ArrowRight, Baby, Car, Clock3, MapPin, MessageCircle, Music2, Phone, type LucideIcon } from "lucide-react";
import type { OperationsConfig } from "../lib/operations-config.ts";
import { groupedOpeningHours } from "../lib/opening-hours";
import { displayPhone } from "../lib/guest-info";
import { withLocale, type Locale } from "../lib/i18n";
import { directionsHref, telHref, whatsappHref } from "../lib/story-info";

// Visible focus ring for links on the dark card and on the cream section.
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4c878] focus-visible:ring-offset-2 focus-visible:ring-offset-[#10261e]";
const LINK = `underline underline-offset-4 decoration-[#efc67e]/60 hover:decoration-[#efc67e] rounded-sm ${FOCUS}`;

const FEATURES: { icon: LucideIcon; de: string; en: string }[] = [
  { icon: Car, de: "Parkplätze vor Ort", en: "On-site parking" },
  { icon: Music2, de: "Live-Musik", en: "Live music" },
  { icon: Baby, de: "Kindermenü", en: "Kids' menu" },
];

export function StoryInfoCard({ restaurant, locale }: { restaurant: OperationsConfig["restaurant"]; locale: Locale }) {
  const L = (de: string, en: string) => (locale === "en" ? en : de);
  const { address, phone } = restaurant.contact;
  const hours = groupedOpeningHours(restaurant.openingHours, locale);

  return (
    <aside aria-label={L("Besuchsinformationen", "Visiting information")} className="rounded-[2rem] bg-[#10261e] p-7 text-[#f8edda] shadow-[0_24px_60px_-28px_rgba(16,38,30,.55)] sm:p-9">
      <dl className="grid gap-7 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-[#efc67e]"><Clock3 size={16} aria-hidden="true" />{L("Öffnungszeiten", "Opening hours")}</dt>
          <dd className="mt-3 grid gap-1 leading-7">
            {hours.map((row) => <div key={row.days} className="flex justify-between gap-6"><span>{row.days}</span><span>{row.hours}</span></div>)}
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-[#efc67e]"><MapPin size={16} aria-hidden="true" />{L("Adresse", "Address")}</dt>
          <dd className="mt-3 leading-7">
            <a href={directionsHref(address)} target="_blank" rel="noopener noreferrer" aria-label={L("Route zu Bailamos in Google Maps (öffnet in neuem Tab)", "Directions to Bailamos in Google Maps (opens in a new tab)")} className={LINK}>{address}</a>
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-[#efc67e]"><Phone size={16} aria-hidden="true" />{L("Telefon", "Phone")}</dt>
          <dd className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 leading-7">
            <a href={telHref(phone)} className={LINK}>{displayPhone(phone)}</a>
            <a href={whatsappHref(phone)} target="_blank" rel="noopener noreferrer" aria-label={L("WhatsApp schreiben (öffnet in neuem Tab)", "Message on WhatsApp (opens in a new tab)")} className={`inline-flex items-center gap-1.5 rounded-full border border-[#efc67e]/50 px-3 py-1 text-sm font-semibold hover:bg-white/5 ${FOCUS}`}><MessageCircle size={15} aria-hidden="true" />WhatsApp</a>
          </dd>
        </div>
      </dl>

      <ul className="mt-8 flex flex-wrap gap-2" aria-label={L("Ausstattung", "Features")}>
        {FEATURES.map(({ icon: Icon, de, en }) => (
          <li key={de} className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm">
            <Icon size={15} aria-hidden="true" className="text-[#efc67e]" />{L(de, en)}
          </li>
        ))}
      </ul>

      <div className="mt-8 flex flex-wrap gap-3">
        <a href={withLocale("/reservieren", locale)} className={`button-primary ${FOCUS}`}>{L("Tisch reservieren", "Book a table")} <ArrowRight size={17} aria-hidden="true" /></a>
        <a href={withLocale("/menu", locale)} className={`button-glass ${FOCUS}`}>{L("Speisekarte ansehen", "View menu")}</a>
      </div>
    </aside>
  );
}
