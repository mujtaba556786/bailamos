// Small badges for the admin reservation list, so staff see occasions, diet and notes at a glance:
// 🎂 birthday, 💍 anniversary, 🎄💼💐🎉 other occasions, 🥗 dietary need, 📝 note, ⚠️ something to prepare or answer.
// Pure functions on the reservation's own fields; the text is rendered by React as plain text (never as HTML).

import { occasionDisplay } from './occasions.ts';

export type BadgeKind = 'birthday' | 'anniversary' | 'occasion' | 'dietary' | 'note' | 'action';
export type Badge = { kind: BadgeKind; icon: string; label: string; title: string };
export type BadgeInput = {
  occasion?: string | null;
  dietary?: string | null;
  notes?: string | null;
  guest_count?: number | null;
  table_id?: string | null;
};

// Colours with at least 4.5:1 contrast (checked in scripts/test-reservation-badges.mjs).
export const BADGE_TONES: Record<BadgeKind, { text: string; background: string; className: string }> = {
  birthday: { text: "#9D174D", background: "#FCE7F3", className: "bg-[#FCE7F3] text-[#9D174D]" },
  anniversary: { text: "#5B21B6", background: "#EDE9FE", className: "bg-[#EDE9FE] text-[#5B21B6]" },
  occasion: { text: "#075985", background: "#E0F2FE", className: "bg-[#E0F2FE] text-[#075985]" },
  dietary: { text: "#065F46", background: "#D1FAE5", className: "bg-[#D1FAE5] text-[#065F46]" },
  note: { text: "#10261E", background: "#F1EADF", className: "bg-[#F1EADF] text-[#10261E]" },
  action: { text: "#92400E", background: "#FEF3C7", className: "bg-[#FEF3C7] text-[#92400E]" },
};

export const LARGE_GROUP = 8;
export const NOTE_PREVIEW = 70;

// "Nein", "Keine", "-", "no" … are not a note.
const NOTHING = /^(nein|keine?|kein(e|er|en)?\s+(wünsche|anmerkungen|besonderheiten)|nichts|no|none|nope|n\/a|-+|–|—|\.|\/)[.!]?$/i;
export function meaningful(value: string | null | undefined): string {
  const text = (value || '').replace(/\s+/g, ' ').trim();
  return text && !NOTHING.test(text) ? text : '';
}

const BIRTHDAY = /geburtstag|geb\.?tag|birthday|b-?day|\bwird\s+\d{1,3}\b|\bturns\s+\d{1,3}\b/i;
const ANNIVERSARY = /jahrestag|hochzeitstag|anniversary/i;
const PROPOSAL = /heiratsantrag|verlobung|antrag\s+machen|\bproposal\b|\bpropose\b|engagement/i;
const DIET = /vegan|vegetar|glutenfrei|gluten|zöliak|celiac|coeliac|laktose|lactose|allergi|unverträglich|intoleran|nuss|nüsse|\bnuts?\b|erdnuss|peanut|halal|koscher|kosher|kein(e|en)?\s+(fleisch|schwein)|no\s+(meat|pork)/i;
// "keine Allergien", "no allergies" mention a diet word but ask for nothing.
const NO_DIET = /\b(keine|keinerlei|ohne|no|not\s+any)\s+(allergien|allergie|allergies|allergy|unverträglichkeiten|intolerances?)\b/gi;
const QUESTION = /\?|^(darf|dürfen|kann|können|ist|sind|gibt\s+es|habt\s+ihr|haben\s+sie|could|can|is|are|do\s+you)\b/im;
const TABLE_WISH = /fenster|terrasse|draußen|draussen|außen|aussen|ecke|ecktisch|kamin|ruhig(er|en)?\s+tisch|tisch\s*(nr\.?\s*)?\d+|window|terrace|outside|outdoor|corner|booth|quiet\s+table|table\s*\d+/i;
const SMALL_CHILD = /baby|säugling|kleinkind|kinderstuhl|hochstuhl|high\s*chair|kinderwagen|buggy|toddler|stroller|pram/i;

function noTable(tableId: string | null | undefined) {
  const id = (tableId || '').trim();
  return !id || id === 'restaurant-choice';
}

export type ActionReason = { code: 'proposal' | 'question' | 'table' | 'child' | 'group'; short: string; text: string };

// Why staff must do something before the guests arrive (empty = nothing to do).
export function actionReasons(r: BadgeInput): ActionReason[] {
  const note = meaningful(r.notes);
  const reasons: ActionReason[] = [];
  if ((r.occasion || '').trim() === 'proposal' || (note && PROPOSAL.test(note))) reasons.push({ code: 'proposal', short: 'Antrag', text: 'Heiratsantrag: diskreten Tisch und Ablauf mit dem Gast absprechen' });
  if (note && QUESTION.test(note)) reasons.push({ code: 'question', short: 'Frage', text: 'Frage im Hinweis beantworten' });
  if (note && TABLE_WISH.test(note) && noTable(r.table_id)) reasons.push({ code: 'table', short: 'Tischwunsch', text: 'Tischwunsch, noch kein Tisch zugewiesen' });
  if (note && SMALL_CHILD.test(note)) reasons.push({ code: 'child', short: 'Kinderstuhl', text: 'Baby/Kleinkind: Kinderstuhl bereitstellen' });
  const guests = r.guest_count || 0;
  if (guests >= LARGE_GROUP) reasons.push({ code: 'group', short: `${guests} Gäste`, text: `Große Gruppe (${guests} Gäste): Plätze planen` });
  return reasons;
}

export function dietaryNeed(r: BadgeInput): string {
  const dietary = meaningful(r.dietary);
  if (dietary) return dietary === 'vegan' ? 'Vegan' : dietary === 'vegetarian' ? 'Vegetarisch' : dietary;
  const note = meaningful(r.notes).replace(NO_DIET, '');
  return DIET.test(note) ? 'siehe Hinweis' : '';
}

export function notePreview(notes: string | null | undefined, max = NOTE_PREVIEW): string {
  const note = meaningful(notes);
  return note.length > max ? `${note.slice(0, max - 1).trimEnd()}…` : note;
}

export function reservationBadges(r: BadgeInput): Badge[] {
  const note = meaningful(r.notes);
  const occasion = (r.occasion || '').trim();
  const badges: Badge[] = [];
  if (occasion === 'birthday' || BIRTHDAY.test(note)) badges.push({ kind: 'birthday', icon: '🎂', label: 'Geburtstag', title: 'Geburtstag' });
  if (occasion === 'anniversary' || ANNIVERSARY.test(note)) badges.push({ kind: 'anniversary', icon: '💍', label: 'Jahrestag', title: 'Jahrestag / Hochzeitstag' });
  const other = occasion === 'birthday' || occasion === 'anniversary' ? null : occasionDisplay(occasion);
  if (other) badges.push({ kind: 'occasion', icon: other.icon, label: other.label, title: `Anlass: ${other.label}` });
  const diet = dietaryNeed(r);
  if (diet) badges.push({ kind: 'dietary', icon: '🥗', label: diet, title: `Ernährung: ${diet}` });
  if (note) badges.push({ kind: 'note', icon: '📝', label: 'Hinweis', title: note });
  const reasons = actionReasons(r);
  if (reasons.length) badges.push({ kind: 'action', icon: '⚠️', label: reasons.map((x) => x.short).join(' · '), title: reasons.map((x) => x.text).join(' · ') });
  return badges;
}
