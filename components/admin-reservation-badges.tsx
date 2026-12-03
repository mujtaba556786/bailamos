import { BADGE_TONES, actionReasons, notePreview, reservationBadges, type BadgeInput } from "../lib/reservation-badges";

// One row of the reservation list: occasion, diet, note and "to do" at a glance, plus the start of the note.
// Guest text is rendered as React text (escaped), never as HTML.
export function ReservationBadges({ item }: { item: BadgeInput }) {
  const badges = reservationBadges(item);
  if (!badges.length) return null;
  const preview = notePreview(item.notes);
  return <span className="mt-2 block">
    <span className="flex flex-wrap gap-1.5">
      {badges.map(badge => <span key={badge.kind} title={badge.title} className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE_TONES[badge.kind].className}`}><span aria-hidden="true">{badge.icon}</span><span className="truncate">{badge.label}</span></span>)}
    </span>
    {preview && <span className="mt-1 block truncate text-xs italic text-[#10261e]/70">„{preview}“</span>}
  </span>;
}

// In the opened reservation: what staff should prepare or answer.
export function ReservationActions({ item }: { item: BadgeInput }) {
  const reasons = actionReasons(item);
  if (!reasons.length) return null;
  return <div role="note" className="mt-6 rounded-2xl bg-[#FEF3C7] p-4 text-sm text-[#92400E]">
    <p className="font-semibold">⚠️ Vorbereiten</p>
    <ul className="mt-2 list-disc space-y-1 pl-5">{reasons.map(reason => <li key={reason.code}>{reason.text}</li>)}</ul>
  </div>;
}
