"use client";

import { OPEN_CONSENT_EVENT } from "../lib/consent";

// Footer link: reopens the cookie banner so visitors can change or withdraw their choice at any time.
export function CookieSettingsLink({ label, className }: { label: string; className?: string }) {
  return <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN_CONSENT_EVENT))} className={className}>{label}</button>;
}
