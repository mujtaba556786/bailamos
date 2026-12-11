"use client";
import { useEffect, useState } from "react";
import { ChevronRight, Clock3, Loader2, Lock, Unlock, Zap } from "lucide-react";
import { isActiveNow, type BlockedPeriod } from "../lib/blocked-periods";

// "Temporäre Reservierungssperre": stop new ONLINE bookings for a time range on a day (e.g. today 17:00–19:00).
// Existing reservations stay as they are; walk-ins are not affected. Lives in the reservations tab.
type View = { periods: BlockedPeriod[]; today: string; now: string };
const QUICK = { start: "17:00", end: "19:00" };

export function AdminBlockedPeriods() {
  const [data, setData] = useState<View | null>(null);
  const [date, setDate] = useState("");
  const [start, setStart] = useState(QUICK.start);
  const [end, setEnd] = useState(QUICK.end);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function call(method: "POST" | "DELETE", body: unknown) {
    const response = await fetch("/api/admin/blocked-periods", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const result = (await response.json()) as View & { error?: string; added?: { period: BlockedPeriod; merged: boolean } | null };
    if (!response.ok) throw new Error(result.error || "Änderung fehlgeschlagen.");
    setData(result);
    setDate((current) => current || result.today);
    return result;
  }

  useEffect(() => {
    let active = true;
    fetch("/api/admin/blocked-periods")
      .then(async (response) => ({ ok: response.ok, result: (await response.json()) as View & { error?: string } }))
      .then(({ ok, result }) => {
        if (!active) return;
        if (!ok) { setError(result.error || "Sperren konnten nicht geladen werden."); return; }
        setData(result);
        setDate((current) => current || result.today);
      })
      .catch(() => { if (active) setError("Sperren konnten nicht geladen werden."); });
    return () => { active = false; };
  }, []);

  async function block(period: { date: string; start: string; end: string }, key: string) {
    setBusy(key); setError(""); setNotice("");
    try {
      const result = await call("POST", period);
      const joined = result.added?.merged ? result.added.period : null;
      setNotice(joined
        ? `Mit bestehender Sperre zusammengeführt: ${label(joined.date)}, ${joined.start}–${joined.end} Uhr. Gilt sofort für die Website.`
        : `Gesperrt: ${label(period.date)}, ${period.start}–${period.end} Uhr. Gilt sofort für die Website.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Sperren fehlgeschlagen."); }
    finally { setBusy(""); }
  }

  async function reopen(period: BlockedPeriod) {
    setBusy(period.id); setError(""); setNotice("");
    try {
      await call("DELETE", { id: period.id });
      setNotice(`Wieder geöffnet: ${label(period.date)}, ${period.start}–${period.end} Uhr.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Öffnen fehlgeschlagen."); }
    finally { setBusy(""); }
  }

  function label(day: string) {
    if (data && day === data.today) return "Heute";
    return new Date(`${day}T12:00:00Z`).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" });
  }

  const periods = data?.periods ?? [];
  const quickTaken = !!data && periods.some((p) => p.date === data.today && p.start <= QUICK.start && QUICK.end <= p.end);
  const quickOver = !!data && data.now >= QUICK.end;

  return (
    <details className="group mt-8 rounded-[2rem] bg-white shadow-sm">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 sm:px-7 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2 font-display text-2xl"><Clock3 size={19} aria-hidden="true" className="text-[#a52520]" />Temporäre Reservierungssperre
          {periods.length > 0 && <span className="rounded-full bg-[#a52520] px-2.5 py-0.5 font-sans text-xs font-semibold text-white">{periods.length}</span>}
        </span>
        <ChevronRight size={20} aria-hidden="true" className="transition group-open:rotate-90" />
      </summary>
      <div className="border-t border-[#10261e]/10 p-5 sm:p-7">
        <p className="text-sm text-[#10261e]/60">Sperrt nur neue <strong>Online</strong>-Reservierungen für Ankunftszeiten ab „Von“ bis vor „Bis“. Bestehende Reservierungen bleiben bestehen, Laufkundschaft ist nicht betroffen.</p>

        <button type="button" onClick={() => data && void block({ date: data.today, ...QUICK }, "quick")} disabled={!data || !!busy || quickTaken || quickOver} className="button-primary mt-5 w-full justify-center disabled:opacity-45 sm:w-auto">
          {busy === "quick" ? <Loader2 className="animate-spin" size={17} /> : <Zap size={17} />} {quickTaken ? "Heute 17:00–19:00 ist gesperrt" : "Heute 17:00–19:00 sperren"}
        </button>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
          <label className="col-span-2 grid gap-1 text-sm">Datum
            <input type="date" value={date} min={data?.today} onChange={(e) => setDate(e.target.value)} className="min-h-11 rounded-xl border px-3 text-base" />
          </label>
          <label className="grid gap-1 text-sm">Von
            <input type="time" step={1800} value={start} onChange={(e) => setStart(e.target.value)} className="min-h-11 rounded-xl border px-3 text-base" />
          </label>
          <label className="grid gap-1 text-sm">Bis
            <input type="time" step={1800} value={end} onChange={(e) => setEnd(e.target.value)} className="min-h-11 rounded-xl border px-3 text-base" />
          </label>
          <button type="button" onClick={() => void block({ date, start, end }, "form")} disabled={!data || !!busy || !date || !start || !end} className="button-primary col-span-2 justify-center disabled:opacity-45">
            {busy === "form" ? <Loader2 className="animate-spin" size={17} /> : <Lock size={17} />} Zeitraum sperren
          </button>
        </div>

        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

        <h3 className="mt-6 font-semibold">Aktive und geplante Sperren</h3>
        <ul className="mt-3 grid gap-2">
          {!data && !error && <li className="text-sm text-[#10261e]/50">Wird geladen…</li>}
          {data && periods.length === 0 && <li className="text-sm text-[#10261e]/50">Keine Sperren. Online sind alle Zeiten buchbar.</li>}
          {periods.map((period) => {
            const live = !!data && isActiveNow(period, data.today, data.now);
            return (
              <li key={period.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#10261e]/10 px-4 py-3">
                <span className="flex flex-wrap items-center gap-2">
                  <strong>{label(period.date)}</strong><span>{period.start}–{period.end} Uhr</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${live ? "bg-[#a52520]/10 text-[#a52520]" : "bg-[#f4f0e8] text-[#10261e]/65"}`}>{live ? "Jetzt aktiv" : "Geplant"}</span>
                </span>
                <button type="button" onClick={() => void reopen(period)} disabled={!!busy} aria-label={`${label(period.date)} ${period.start}–${period.end} wieder öffnen`} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#10261e]/20 px-4 text-sm font-semibold disabled:opacity-45">
                  {busy === period.id ? <Loader2 className="animate-spin" size={16} /> : <Unlock size={16} />} Wieder öffnen
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </details>
  );
}
