// Visiting info beside the homepage intro: hours, address, phone (+ WhatsApp) and two small facts.
// Deliberately quiet (light card, small text, no buttons): reserving and the menu already sit in the
// header, the hero and the bottom bar. All facts come from the operations config (restaurant.json).
import { Clock3, MapPin, MessageCircle, Phone } from "lucide-react";
import type { OperationsConfig } from "../lib/operations-config.ts";
import { groupedOpeningHours } from "../lib/opening-hours";
import { displayPhone } from "../lib/guest-info";
import type { Locale } from "../lib/i18n";
import { directionsHref, telHref, whatsappHref } from "../lib/story-info";

const FOCUS = "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c68a3b] focus-visible:ring-offset-2 focus-visible:ring-offset-[#fbf6ec]";
const LINK = `underline decoration-[#c68a3b]/50 underline-offset-4 hover:decoration-[#c68a3b] ${FOCUS}`;
const ICON = "mt-0.5 shrink-0 text-[#c68a3b]";

export function StoryInfoCard({ restaurant, locale }: { restaurant: OperationsConfig["restaurant"]; locale: Locale }) {
  const L = (de: string, en: string) => (locale === "en" ? en : de);
  const { address, phone } = restaurant.contact;
  // WhatsApp runs on the mobile number; the phone number is the landline (no WhatsApp).
  const whatsapp = restaurant.contact.whatsapp || phone;
  const hours = groupedOpeningHours(restaurant.openingHours, locale);

  return (
    <aside aria-label={L("Besuchsinformationen", "Visiting information")} className="rounded-3xl border border-[#10261e]/10 bg-[#fbf6ec] p-6 text-[15px] leading-6 text-[#10261e] shadow-[0_12px_32px_-24px_rgba(16,38,30,.4)] sm:p-7">
      <ul className="grid gap-4">
        <li className="flex gap-3">
          <Clock3 size={18} aria-hidden="true" className={ICON} />
          <div><span className="sr-only">{L("Öffnungszeiten", "Opening hours")}: </span>
            {hours.map((row) => <p key={row.days}><span className="font-semibold">{row.days}</span> · {row.hours}</p>)}
          </div>
        </li>
        <li className="flex gap-3">
          <MapPin size={18} aria-hidden="true" className={ICON} />
          <a href={directionsHref(address)} target="_blank" rel="noopener noreferrer" aria-label={L(`Route zu ${address} in Google Maps (öffnet in neuem Tab)`, `Directions to ${address} in Google Maps (opens in a new tab)`)} className={LINK}>{address}</a>
        </li>
        <li className="flex gap-3">
          <Phone size={18} aria-hidden="true" className={ICON} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <a href={telHref(phone)} className={LINK}>{displayPhone(phone)}</a>
            <a href={whatsappHref(whatsapp)} target="_blank" rel="noopener noreferrer" aria-label={L("WhatsApp schreiben (öffnet in neuem Tab)", "Message on WhatsApp (opens in a new tab)")} className={`inline-flex items-center gap-1 text-sm font-semibold text-[#10261e]/75 hover:text-[#10261e] ${FOCUS}`}><MessageCircle size={15} aria-hidden="true" />WhatsApp</a>
          </div>
        </li>
      </ul>
      <p className="mt-5 border-t border-[#10261e]/10 pt-4 text-sm text-[#10261e]/65">{L("Parkplätze direkt am Haus · Kindermenü", "On-site parking · Kids' menu")}</p>
    </aside>
  );
}
