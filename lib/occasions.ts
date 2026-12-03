// Occasions guests can pick in the booking form, in one place for the form, the admin labels and the badges.
// Stored in reservations.occasion as the id ("birthday", …). "Sonstiges" stores the guest's own words instead
// (max 60 characters), and older bookings may hold free text too: both are shown as text, never as HTML.

export type OccasionId = 'birthday' | 'anniversary' | 'christmas' | 'business' | 'proposal' | 'other';
export type Occasion = { id: OccasionId; de: string; en: string; icon: string; seasonal?: true };

export const OCCASIONS: Occasion[] = [
  { id: 'birthday', de: 'Geburtstag', en: 'Birthday', icon: '🎂' },
  { id: 'anniversary', de: 'Jahrestag', en: 'Anniversary', icon: '💍' },
  { id: 'christmas', de: 'Weihnachtsfeier', en: 'Christmas party', icon: '🎄', seasonal: true },
  { id: 'business', de: 'Firmenfeier / Geschäftsessen', en: 'Company event / business dinner', icon: '💼' },
  { id: 'proposal', de: 'Heiratsantrag / Verlobung', en: 'Proposal / engagement', icon: '💐' },
  { id: 'other', de: 'Sonstiges', en: 'Other', icon: '🎉' },
];

export const OTHER_MAX = 60;

// Christmas parties are offered for booking dates from 15 November to 6 January.
export function inChristmasSeason(date: string): boolean {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(date || '');
  if (!m) return false;
  const md = `${m[1]}-${m[2]}`;
  return md >= '11-15' || md <= '01-06';
}

// The choices for one booking date (Weihnachtsfeier only in season).
export function occasionOptions(date: string): Occasion[] {
  const season = inChristmasSeason(date);
  return OCCASIONS.filter((o) => !o.seasonal || season);
}

export function findOccasion(value: string | null | undefined): Occasion | undefined {
  const id = (value || '').trim();
  return OCCASIONS.find((o) => o.id === id);
}

// What the form sends: the id, or for "Sonstiges" the guest's own words (fallback "other").
export function occasionForSubmit(selected: string, otherText: string, date: string): string {
  if (selected === 'other') {
    const text = otherText.replace(/\s+/g, ' ').trim().slice(0, OTHER_MAX);
    return text || 'other';
  }
  return occasionOptions(date).some((o) => o.id === selected) ? selected : '';
}

// Label and icon for the admin: known ids get their German name, free text is shown as written.
export function occasionDisplay(value: string | null | undefined): { id: OccasionId | 'text'; label: string; icon: string } | null {
  const raw = (value || '').trim();
  if (!raw) return null;
  const known = findOccasion(raw);
  if (known) return { id: known.id, label: known.de, icon: known.icon };
  return { id: 'text', label: raw, icon: '🎉' };
}
