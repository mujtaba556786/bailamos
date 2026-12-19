"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, Copy, Users } from "lucide-react";
import { SiteHeader } from "./site-header";
import { MobileQuickNav } from "./mobile-quick-nav";
import { NewsletterSignup } from "./newsletter-signup";
import { addDays, berlinDate } from "../lib/booking-policy";
import { withLocale,type Locale } from "../lib/i18n";
import type { ReservationLimits } from "../lib/reservation-limits.ts";
import { firstBookableDay, isBeforeOpening, openingDayLabel } from "../lib/opening-state.ts";
import { successfulReservationId, trackReservationSuccess } from "../lib/conversion-tracking";
import { currentAttribution } from "../lib/attribution-store";
import { OTHER_MAX, occasionForSubmit, occasionOptions } from "../lib/occasions";

// Show 2026-10-30 as 30.10.2026 (de) or 10/30/2026 (en) for guests.
function displayDate(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-US", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" }).format(new Date(`${value}T12:00:00`));
}

type Range = { start: string; end: string };
// Quiet fetch of a day's times (no loading state); used to keep the list current.
async function fetchSlots(date: string, guests: number): Promise<Result | null> {
  try { const response = await fetch(`/api/reservations?date=${date}&guests=${guests}`); return response.ok ? await response.json() as Result : null; } catch { return null; }
}
type Result = { ok?: boolean; error?: string; tables?: { id: string }[]; times?:string[]; maxGuests?:number; horizonDays?:number; guestLimit?:number; largeGroupNote?:{de:string;en:string}; reservation?: { id: string }; cancellationToken?: string; blocked?: boolean; blockedReason?: string; code?: string; blockedSlots?: string[]; blockedRanges?: Range[]; contact?: { phone?: string; email?: string } };
const emptyDetails = { name: "", phone: "", email: "", occasion: "", occasionOther: "", dietary: "", notes: "", feedback: false };

// children: the server-rendered info block (address, hours, how to book). Shown below the form, hidden after sending.
export function ReservationExperience({locale,children,limits}:{locale:Locale;children?:React.ReactNode;limits:ReservationLimits}) {
  const L=(de:string,en:string)=>locale==="en"?en:de;
  const today = berlinDate();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const firstDay = firstBookableDay(today);
  const beforeOpening = isBeforeOpening(today);
  const [date, setDate] = useState(firstDay);
  // Weihnachtsfeier only shows for dates in the Christmas season (lib/occasions.ts).
  const occasionChoices = occasionOptions(date);
  const [time, setTime] = useState("");
  const [guests, setGuests] = useState(2);
  const [nextFreeDate,setNextFreeDate]=useState("");
  const [times,setTimes]=useState<string[]>([]),[maxGuests,setMaxGuests]=useState(limits.maxGuests),[guestLimit,setGuestLimit]=useState(limits.guestLimit),[groupNote,setGroupNote]=useState<{de:string;en:string}>(limits.groupNote),[horizonDays,setHorizonDays]=useState(limits.horizonDays),[slotsLoading,setSlotsLoading]=useState(true),[blockedInfo,setBlockedInfo]=useState<{reason:string;phone:string;email:string}|null>(null),[blockedSlots,setBlockedSlots]=useState<string[]>([]),[blockedRanges,setBlockedRanges]=useState<Range[]>([]);
  const [details, setDetails] = useState(emptyDetails);
  const [trap, setTrap] = useState(""); // honeypot: hidden from people, bots fill it
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [id, setId] = useState("");
  const [manageUrl, setManageUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const attempts = useRef(new Map<string, string>());
  const selectedTime = times.includes(time) || blockedSlots.includes(time) ? time : times[0] || "";
  // Temporarily blocked times stay in the list, marked; choosing one explains the closed range and the next free time.
  const slotOptions = [...times, ...blockedSlots].sort();
  const blockedRange = blockedSlots.includes(selectedTime) ? blockedRanges.find(r => r.start <= selectedTime && selectedTime < r.end) || null : null;
  const nextAfterBlock = blockedRange ? times.find(t => t >= blockedRange.end) || "" : "";
  // The home page booking teaser links here with ?date=YYYY-MM-DD&guests=N.
  useEffect(()=>{const params=new URLSearchParams(window.location.search),wantedDate=params.get("date")||"",wantedTime=params.get("time")||"",wantedGuests=Number(params.get("guests"));if(/^\d{4}-\d{2}-\d{2}$/.test(wantedDate)&&wantedDate>=today)setDate(wantedDate);if(/^([01]\d|2[0-3]):[0-5]\d$/.test(wantedTime))setTime(wantedTime);if(Number.isInteger(wantedGuests)&&wantedGuests>=1&&wantedGuests<=8)setGuests(wantedGuests)},[today]);

  useEffect(()=>{let active=true;setSlotsLoading(true);setError("");fetch(`/api/reservations?date=${date}&guests=${guests}`).then(async response=>{const result=await response.json() as Result;if(!response.ok)throw new Error(result.error);if(active){setTimes(result.times||[]);setBlockedInfo(result.blocked?{reason:result.blockedReason||"",phone:result.contact?.phone||"",email:result.contact?.email||""}:null);if(!(result.times||[]).length){void findNextFreeDate(date,guests).then(next=>{if(active)setNextFreeDate(next)})}else setNextFreeDate("");setMaxGuests(result.maxGuests||4);if(result.guestLimit)setGuestLimit(result.guestLimit);if(result.largeGroupNote)setGroupNote(result.largeGroupNote);setHorizonDays(result.horizonDays||180);setBlockedSlots(result.blockedSlots||[]);setBlockedRanges(result.blockedRanges||[]);setTime(current=>(result.times||[]).includes(current)||(result.blockedSlots||[]).includes(current)?current:result.times?.[0]||"")}}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:"Termine konnten nicht geladen werden.")}).finally(()=>{if(active)setSlotsLoading(false)});return()=>{active=false}},[date,guests]);

  // Looks ahead up to two weeks for the first day that still has free times.
  // Keeps the time list current while the guest is choosing (e.g. staff just blocked 17:00–19:00):
  // quietly every 60 s and when the tab is shown again. Only bookable times are ever listed.
  useEffect(()=>{
    if(step!==1)return;
    let active=true;
    const refresh=()=>{void fetchSlots(date,guests).then(result=>{if(active&&result?.times){setTimes(result.times);setBlockedSlots(result.blockedSlots||[]);setBlockedRanges(result.blockedRanges||[])}})};
    const timer=window.setInterval(refresh,60000);
    const onVisible=()=>{if(document.visibilityState==="visible")refresh()};
    document.addEventListener("visibilitychange",onVisible);
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisible)};
  },[date,guests,step]);

  async function findNextFreeDate(from: string, partySize: number) {
    for (let offset = 1; offset <= 14; offset++) {
      const candidate = addDays(from, offset);
      if (candidate > addDays(today, horizonDays)) break;
      const response = await fetch(`/api/reservations?date=${candidate}&guests=${partySize}`);
      const result = await response.json() as Result;
      if (response.ok && result.times?.length) return candidate;
    }
    return "";
  }

  // The server refused a time that staff blocked a moment ago: back to step 1 with fresh times. The chosen time stays
  // selected, so the blocked-range message explains it; the guest picks a new time themselves (never a silent switch).
  async function handleBlockedPeriod(result: Result) {
    if (result.code !== "BLOCKED_PERIOD") return false;
    const fresh = await fetchSlots(date, guests);
    if (fresh?.times) { setTimes(fresh.times); setBlockedSlots(fresh.blockedSlots || []); setBlockedRanges(fresh.blockedRanges || []); }
    setTime(selectedTime);
    setStep(1);
    return true;
  }

  async function findTables() {
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/reservations?date=${date}&time=${selectedTime}&guests=${guests}`);
      const result = await response.json() as Result;
      if (!response.ok) { if (await handleBlockedPeriod(result)) return; throw new Error(result.error); }
      const choices = result.tables || [];
      setTime(selectedTime);
      if (!choices.length) throw new Error(L("Zu diesem Termin ist leider kein Tisch frei. Bitte wählen Sie eine andere Uhrzeit.","No table is available at this time. Please choose another time."));
      setStep(2);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : L("Die Verfügbarkeit konnte nicht geladen werden.","Availability could not be loaded."));
    } finally { setSaving(false); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError("");
    const payload = JSON.stringify({ date, time: selectedTime, guestCount: guests, tableId: "restaurant-choice", customer: { name: details.name, phone: details.phone, email: details.email }, occasion: occasionForSubmit(details.occasion, details.occasionOther, date), dietary: details.dietary, notes: details.notes, marketingConsent: false, feedbackConsent: details.feedback, locale, website: trap, attribution: currentAttribution(window) });
    let key = attempts.current.get(payload);
    if (!key) { key = crypto.randomUUID(); attempts.current.set(payload, key); }
    try {
      const response = await fetch("/api/reservations", { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key }, body: payload });
      const result = await response.json() as Result;
      if (!response.ok && await handleBlockedPeriod(result)) return;
      if (!response.ok || !result.reservation || !result.cancellationToken) throw new Error(result.error || L("Die Reservierung konnte nicht gespeichert werden.","The reservation could not be saved."));
      const url = `${window.location.origin}/reservierungen/${result.reservation.id}/stornieren?token=${encodeURIComponent(result.cancellationToken)}${locale==="en"?"&lang=en":""}`;
      setId(result.reservation.id); setManageUrl(url); setStep(3);
      // Conversion for GTM (Google Ads / Meta): only here, after the API confirmed the reservation; id only, no personal data.
      trackReservationSuccess(successfulReservationId(response.ok, result), guests);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : L("Die Verbindung wurde unterbrochen. Bitte erneut versuchen – Ihre Anfrage wird nicht doppelt gespeichert.","The connection was interrupted. Please try again—your request will not be duplicated."));
    } finally { setSaving(false); }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(manageUrl);
    setCopied(true); window.setTimeout(() => setCopied(false), 1800);
  }

  return <main className="min-h-screen bg-[#0b1712] pb-20 text-[#f5e8d3] lg:pb-0">
    <SiteHeader active="Reservieren" locale={locale} />
    <MobileQuickNav locale={locale}/>
    <div className="mx-auto max-w-7xl px-4 py-7 sm:px-8 sm:py-10 lg:px-10">
      {step < 3 && <header className="mx-auto mb-7 flex max-w-6xl items-end justify-between gap-5">
        <div><p className="eyebrow">{L("Tisch reservieren","Reserve a table")}</p><h1 className="font-display mt-2 text-4xl sm:text-5xl">{L("Ihr Abend bei Bailamos","Your evening at Bailamos")}</h1></div>
        <p className="shrink-0 text-sm text-white/55">{L("Schritt","Step")} {step} {L("von","of")} 2</p>
      </header>}

      {step === 1 && <section className="mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] border border-[#c68a3b]/25 bg-[#fff8ec] text-[#10261e] shadow-2xl lg:grid-cols-[.8fr_1.2fr]">
        <div className="relative min-h-64 lg:min-h-[590px]">
          <Image src="/table-corner.webp" alt={L("Gemütlicher Tisch im Bailamos","Cosy table at Bailamos")} fill priority className="object-cover" sizes="(max-width: 1024px) 100vw, 40vw" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#10261e]/90 via-transparent to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-7 text-white sm:p-9"><p className="font-display text-3xl">{L("Mexikanischer Genuss,","Mexican flavours,")}<br />{L("für Sie reserviert.","reserved for you.")}</p><p className="mt-3 max-w-sm text-base text-white/70">{L("Wählen Sie Datum, Uhrzeit und Gästezahl. Wir bestätigen Ihre Reservierung.","Choose date, time and number of guests. We confirm your reservation.")}</p></div>
        </div>
        <div className="flex flex-col justify-center p-6 sm:p-10 lg:p-12">
          {beforeOpening&&<p className="mb-4 rounded-xl bg-[#efc67e] px-4 py-3 text-sm font-semibold text-[#10261e]">{L(`Wir eröffnen am ${openingDayLabel("de")} – buchen Sie jetzt Ihren ersten Abend.`,`We open on ${openingDayLabel("en")} – book your first evening now.`)}</p>}
          <h2 className="font-display text-4xl">{L("Wann kommen Sie?","When are you coming?")}</h2>
          <div className="mt-8 grid gap-5 sm:grid-cols-2">
            <label className="grid gap-2 text-base font-medium"><span className="flex items-center gap-2"><CalendarDays size={18} /> {L("Datum","Date")}</span><input value={date} min={firstDay} max={addDays(today, horizonDays)} onChange={event => { setDate(event.target.value); setTime(""); setError(""); }} type="date" className="min-h-14 rounded-xl border border-[#10261e]/15 bg-white px-4 text-base" /></label>
            <label className="grid min-w-0 gap-2 text-base font-medium"><span className="flex items-center gap-2"><Clock3 size={18} /> {L("Uhrzeit","Time")}</span><select value={selectedTime} onChange={event => setTime(event.target.value)} className="min-h-14 w-full min-w-0 truncate rounded-xl border border-[#10261e]/15 bg-white px-4 text-base">{!slotOptions.length && <option value="">{slotsLoading ? L("Termine werden geladen…","Loading times…") : blockedInfo ? L("Keine Online-Reservierung","No online booking") : L("Keine Termine verfügbar","No times available")}</option>}{slotOptions.map(value => <option key={value} value={value}>{value}{locale==="de"?" Uhr":""}{blockedSlots.includes(value) ? L(" – keine Online-Reservierung"," – no online booking") : ""}</option>)}</select></label>
            {blockedRange && <p role="alert" className="rounded-xl border border-[#a52520]/30 bg-[#a52520]/5 p-4 text-base leading-7 text-[#7d1b17] sm:col-span-2">{L(`Von ${blockedRange.start} bis ${blockedRange.end} Uhr nehmen wir keine Online-Reservierungen an. `,`From ${blockedRange.start} to ${blockedRange.end} we are not taking online reservations. `)}{nextAfterBlock ? <button type="button" onClick={() => setTime(nextAfterBlock)} className="font-semibold underline">{L(`Bitte wählen Sie eine Uhrzeit ab ${nextAfterBlock} Uhr.`,`Please choose a time from ${nextAfterBlock}.`)}</button> : L("Bitte wählen Sie eine andere Uhrzeit oder einen anderen Tag.","Please choose another time or day.")}</p>}
            {!times.length && !slotsLoading && blockedInfo && <p role="status" className="rounded-xl bg-[#f4f0e8] p-4 text-sm leading-6 sm:col-span-2">{blockedInfo.reason || L("An diesem Tag sind Online-Reservierungen nicht möglich.","Online bookings are not possible on this day.")} {L("Bitte rufen Sie uns an","Please call us")}{blockedInfo.phone && <> <a className="underline" href={`tel:${blockedInfo.phone}`}>{blockedInfo.phone}</a></>} {L("oder schreiben Sie an","or email")}{blockedInfo.email && <> <a className="underline" href={`mailto:${blockedInfo.email}`}>{blockedInfo.email}</a></>}.</p>}
            <p className="rounded-xl bg-[#f4f0e8] p-4 text-sm leading-6 sm:col-span-2">{locale==="en"?groupNote.en:groupNote.de}</p>
            <label className="grid gap-2 text-base font-medium sm:col-span-2"><span className="flex items-center gap-2"><Users size={18} /> {L("Gäste","Guests")}</span><select value={guests} onChange={event => { setGuests(Number(event.target.value)); setError(""); }} className="min-h-14 rounded-xl border border-[#10261e]/15 bg-white px-4 text-base">{Array.from({ length: guestLimit }, (_, index) => index + 1).map(value => <option key={value} value={value}>{value} {value === 1 ? L("Person","person") : L("Personen","people")}</option>)}</select></label>
          </div>
          {guests > maxGuests && <p role="status" className="mt-5 rounded-xl bg-[#fff0d6] p-4 text-base">{L(`Online sind aktuell bis zu ${maxGuests} Personen möglich. Größere Gruppen stimmen Sie bitte direkt mit dem Restaurant ab.`,`Online booking currently supports up to ${maxGuests} guests. Please contact the restaurant directly for larger groups.`)}</p>}
          {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-base text-red-700">{error}</p>}
          {!slotsLoading && !error && !times.length && <div role="status" className="mt-5 rounded-2xl border border-[#c68a3b]/40 bg-[#fff3df] p-5 text-base"><p className="font-semibold">{L("Für diesen Tag sind leider keine Plätze verfügbar.","Sorry, there are no tables available on this day.")}</p>{nextFreeDate && <button type="button" onClick={() => { setDate(nextFreeDate); setTime(""); setError(""); }} className="mt-4 min-h-12 rounded-full bg-[#10261e] px-5 text-sm font-semibold text-white">{L("Nächsten freien Tag ansehen: ","See the next free day: ")}{displayDate(nextFreeDate, locale)}</button>}<p className="mt-4 text-sm text-[#10261e]/65">{L("Oder schreiben Sie uns an","Or write to us at")} <a href="mailto:info@bailamos-waldcafe.de" className="underline">info@bailamos-waldcafe.de</a>.</p></div>}
          <button disabled={saving || slotsLoading || !selectedTime || !!blockedRange || guests > maxGuests} onClick={findTables} className="mt-7 flex min-h-14 w-full items-center justify-between rounded-full bg-[#a52520] px-6 font-semibold text-white transition hover:bg-[#bf3029] disabled:cursor-not-allowed disabled:opacity-45">{saving ? L("Verfügbarkeit wird geprüft…","Checking availability…") : L("Weiter","Continue")}<ArrowRight size={19} /></button>
          <p className="mt-4 text-center text-sm text-[#10261e]/55">{L("Unverbindliche Anfrage · Bestätigung folgt durch das Restaurant","Reservation request · The restaurant will confirm it")}</p>
        </div>
      </section>}

      {step === 2 && <form onSubmit={submit} className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)]">
        <section className="min-w-0">
          <button type="button" onClick={() => { setStep(1); setError(""); }} className="mb-5 inline-flex items-center gap-2 text-sm text-white/65 hover:text-white"><ArrowLeft size={17} /> {L("Termin ändern","Change date or time")}</button>
          <div className="rounded-[2rem] bg-[#fff8ec] p-6 text-[#10261e] sm:p-9">
            <h2 className="font-display text-4xl">{L("Ihre Kontaktdaten","Your contact details")}</h2>
            <p className="mt-2 text-base text-[#10261e]/60">{displayDate(date, locale)} · {selectedTime}{locale==="de"?" Uhr":""} · {guests} {guests === 1 ? L("Person","person") : L("Personen","people")}</p>
            <div className="mt-7 grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2 text-base">Name<input required autoComplete="name" value={details.name} onChange={e => setDetails({...details,name:e.target.value})} className="min-h-13 rounded-xl border bg-white px-4" /></label>
              <label className="grid gap-2 text-base">{L("Telefon","Phone")}<input required type="tel" autoComplete="tel" value={details.phone} onChange={e => setDetails({...details,phone:e.target.value})} className="min-h-13 rounded-xl border bg-white px-4" /></label>
              <label className="grid gap-2 text-base sm:col-span-2">E-Mail<input required type="email" autoComplete="email" value={details.email} onChange={e => setDetails({...details,email:e.target.value})} className="min-h-13 rounded-xl border bg-white px-4" /></label>
              <label className="grid gap-2 text-base">{L("Anlass","Occasion")}<select value={occasionChoices.some(o=>o.id===details.occasion)?details.occasion:""} onChange={e => setDetails({...details,occasion:e.target.value})} className="min-h-13 rounded-xl border bg-white px-4"><option value="">{L("Kein Anlass","No occasion")}</option>{occasionChoices.map(o=><option key={o.id} value={o.id}>{L(o.de,o.en)}</option>)}</select></label>{details.occasion==="other"&&<label className="grid gap-2 text-base">{L("Welcher Anlass?","Which occasion?")}<input value={details.occasionOther} maxLength={OTHER_MAX} onChange={e => setDetails({...details,occasionOther:e.target.value})} placeholder={L("z. B. Klassentreffen","e.g. class reunion")} className="min-h-13 rounded-xl border bg-white px-4"/></label>}
              <label className="grid gap-2 text-base">{L("Ernährung","Dietary preference")}<select value={details.dietary} onChange={e => setDetails({...details,dietary:e.target.value})} className="min-h-13 rounded-xl border bg-white px-4"><option value="">{L("Keine Angabe","None")}</option><option value="vegetarian">{L("Vegetarisch","Vegetarian")}</option><option value="vegan">Vegan</option></select></label>
              <div aria-hidden="true" style={{position:"absolute",left:"-10000px",width:1,height:1,overflow:"hidden"}}><label>Website<input tabIndex={-1} autoComplete="off" value={trap} onChange={e => setTrap(e.target.value)} /></label></div>
              <label className="grid gap-2 text-base sm:col-span-2">{L("Allergien oder Wünsche","Allergies or requests")}<textarea rows={3} value={details.notes} onChange={e => setDetails({...details,notes:e.target.value})} className="rounded-xl border bg-white px-4 py-3" /></label>
            </div>
            <label className="mt-6 flex gap-3 text-base"><input required type="checkbox" className="mt-1 h-5 w-5" /><span>{L("Ich akzeptiere die ","I accept the ")}<a href={withLocale("/agb",locale)} className="underline underline-offset-4">{L("Reservierungsbedingungen","reservation terms")}</a>.</span></label>
            <label className="mt-4 flex gap-3 text-base"><input type="checkbox" checked={details.feedback} onChange={e => setDetails({...details,feedback:e.target.checked})} className="mt-1 h-5 w-5 shrink-0" /><span>{L("Ja, ich möchte nach meinem Besuch eine kurze Feedback-E-Mail erhalten.","Yes, send me a short feedback email after my visit.")}</span></label>
            <p className="mt-3 text-sm leading-6 text-[#10261e]/60">{L("Wir verarbeiten Ihre Angaben, um Ihre Reservierung zu bearbeiten. Mehr dazu in unserer ","We process your details to handle your booking. See our ")}<a href={withLocale("/datenschutz",locale)} className="underline underline-offset-4">{L("Datenschutzerklärung","privacy policy")}</a>.</p>
            {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-base text-red-700">{error}</p>}
          </div>
        </section>
        <aside className="h-fit rounded-[2rem] border border-[#c68a3b]/30 bg-[#10261e] p-6 sm:p-8 lg:sticky lg:top-28">
          <p className="eyebrow">{L("Ihre Auswahl","Your selection")}</p><h3 className="font-display mt-3 text-3xl">{L("Wir bestätigen Ihre Reservierung","We confirm your reservation")}</h3>
          <dl className="mt-7 space-y-4 border-y border-white/10 py-6 text-base"><div className="flex justify-between gap-5"><dt className="text-white/55">{L("Datum","Date")}</dt><dd>{displayDate(date, locale)}</dd></div><div className="flex justify-between gap-5"><dt className="text-white/55">{L("Uhrzeit","Time")}</dt><dd>{selectedTime}{locale==="de"?" Uhr":""}</dd></div><div className="flex justify-between gap-5"><dt className="text-white/55">{L("Gäste","Guests")}</dt><dd>{guests}</dd></div></dl>
          <button disabled={saving} className="mt-7 flex min-h-14 w-full items-center justify-between gap-3 whitespace-nowrap rounded-full bg-[#a52520] px-6 font-semibold text-white hover:bg-[#bf3029] disabled:opacity-50">{saving ? L("Anfrage wird gesendet…","Sending request…") : L("Reservierung anfragen","Request reservation")}<ArrowRight size={19} /></button>
          <p className="mt-4 text-sm leading-6 text-white/50">{L("Sie erhalten zunächst eine Anfragebestätigung. Das Restaurant bestätigt Ihre Reservierung anschließend verbindlich.","You will first receive a request confirmation. The restaurant will then confirm your reservation.")}</p>
        </aside>
      </form>}

      {step === 3 && <section className="mx-auto max-w-2xl py-12 text-center">
        <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-[#d6a45f] text-[#10261e]"><Check size={36} /></span>
        <p className="eyebrow mt-8">{L("Anfrage","Request")} {id}</p><h1 className="font-display mt-3 text-5xl sm:text-6xl">{L("Ihre Anfrage ist eingegangen.","Your request has been received.")}</h1>
        <p className="mx-auto mt-5 max-w-xl text-lg leading-8 text-white/65">{L("Wir haben Ihre Reservierungsanfrage gespeichert. Die Reservierung ist erst nach Bestätigung durch das Restaurant verbindlich.","We saved your reservation request. Your reservation is confirmed only after the restaurant accepts it.")}</p>
        <div className="mt-9 rounded-2xl border border-[#c68a3b]/30 bg-white/5 p-6 text-left"><strong className="text-lg">{L("Diesen Link sicher aufbewahren","Keep this link safe")}</strong><p className="mt-2 text-sm leading-6 text-white/55">{L("Damit können Sie Ihre Anfrage später verwalten oder stornieren. Der Link ist persönlich und sollte nicht weitergegeben werden.","Use it to manage or cancel your request later. This link is personal and should not be shared.")}</p><button onClick={copyLink} className="button-secondary mt-5 w-full"><Copy size={17} />{copied ? L("Link kopiert","Link copied") : L("Verwaltungslink kopieren","Copy management link")}</button><a href={manageUrl} className="mt-4 block text-center text-sm text-[#d6a45f] underline underline-offset-4">{L("Reservierung jetzt verwalten","Manage reservation now")}</a></div>
        <div className="mx-auto mt-8 max-w-xl rounded-2xl border border-[#c68a3b]/30 bg-white/5 p-6 text-left"><p className="font-semibold">{L("Als Erste von neuen Events erfahren?","Be the first to hear about new events?")}</p><p className="mt-1 text-sm text-white/55">{L("Besondere Abende, Live-Musik und neue Gerichte: Wir schreiben nur, wenn es etwas Neues gibt. Ihre E-Mail-Adresse ist schon eingetragen. Freiwillig, Sie bestätigen die Anmeldung per E-Mail.","Special evenings, live music and new dishes: we only write when there is something new. Your email address is already filled in. Optional, you confirm the sign-up by email.")}</p><div className="mt-4"><NewsletterSignup lang={locale} defaultEmail={details.email} /></div></div>
        <a href={withLocale("/",locale)} className="button-primary mt-8">{L("Zur Startseite","Back to home")}</a>
      </section>}
      {step < 3 && children}
    </div>
  </main>;
}
