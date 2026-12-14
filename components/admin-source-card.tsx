"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { addDays, berlinDate } from "../lib/booking-policy";

type Row = { source: string; reservations: number; guests: number; confirmed: number; confirmedGuests: number; pending: number; cancelled: number };
type Report = { rows: Row[]; totals: Omit<Row, "source">; campaigns: { campaign: string; reservations: number }[] };

const LABELS: Record<string, string> = {
  facebook: "Facebook", instagram: "Instagram", google_ads: "Google Ads", google_organic: "Google (organisch)", google_business: "Google-Unternehmensprofil",
  direct: "Direkt", unknown: "Unbekannt (vor Einführung)",
};
export function sourceLabel(source: string) { return LABELS[source] || `Verweis: ${source}`; }

// Reservations by source, counted by the day the guest booked. Admin key only (the API refuses staff).
export function AdminSourceCard({ adminKey }: { adminKey: string }) {
  const today = berlinDate();
  const presets = [
    { id: "today", label: "Heute", from: today },
    { id: "7", label: "7 Tage", from: addDays(today, -6) },
    { id: "30", label: "30 Tage", from: addDays(today, -29) },
  ];
  const [preset, setPreset] = useState("30");
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [campaign, setCampaign] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!adminKey || !from || !to || from > to) return;
    let active = true;
    const query = new URLSearchParams({ from, to, ...(campaign ? { campaign } : {}) });
    fetch(`/api/admin/sources?${query}`)
      .then(async response => {
        const result = await response.json() as Report & { error?: string };
        if (response.status === 403) { if (active) setHidden(true); return; }
        if (!response.ok) throw new Error(result.error || "Herkunft konnte nicht geladen werden.");
        if (active) { setReport(result); setError(""); }
      })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Herkunft konnte nicht geladen werden."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false };
  }, [adminKey, from, to, campaign]);

  if (hidden) return null; // staff key: marketing numbers are for the admin only
  const choose = (id: string, start: string) => { setPreset(id); setFrom(start); setTo(today); setLoading(true); };

  return <section aria-labelledby="source-card-title" className="mt-6 overflow-hidden rounded-[2rem] bg-white shadow-sm">
    <div className="flex flex-col gap-4 border-b border-[#10261e]/10 p-5 lg:flex-row lg:items-end lg:justify-between">
      <div><h2 id="source-card-title" className="font-display text-2xl">Reservierungen nach Herkunft</h2><p className="mt-1 text-sm text-[#10261e]/55">Echte Reservierungen aus der Datenbank, nach Buchungsdatum. „Bestätigt“ = bestätigt, angekommen, platziert oder abgeschlossen.</p></div>
      <div className="flex flex-wrap items-end gap-2">
        {presets.map(item => <button key={item.id} onClick={() => choose(item.id, item.from)} aria-pressed={preset === item.id} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${preset === item.id ? "bg-[#10261e] text-white" : "border border-[#10261e]/15 hover:bg-[#fff8ec]"}`}>{item.label}</button>)}
        <label className="grid gap-1 text-xs font-semibold">Von<input type="date" value={from} max={to} onChange={e => { setPreset("custom"); setFrom(e.target.value); setLoading(true); }} className="min-h-10 rounded-xl border border-[#10261e]/15 px-3 text-sm font-normal" /></label>
        <label className="grid gap-1 text-xs font-semibold">Bis<input type="date" value={to} min={from} onChange={e => { setPreset("custom"); setTo(e.target.value); setLoading(true); }} className="min-h-10 rounded-xl border border-[#10261e]/15 px-3 text-sm font-normal" /></label>
        <label className="grid gap-1 text-xs font-semibold">Kampagne<select value={campaign} onChange={e => { setCampaign(e.target.value); setLoading(true); }} className="min-h-10 rounded-xl border border-[#10261e]/15 px-3 text-sm font-normal"><option value="">Alle</option>{report?.campaigns.map(item => <option key={item.campaign} value={item.campaign}>{item.campaign} ({item.reservations})</option>)}</select></label>
      </div>
    </div>
    {error && <p role="alert" className="flex items-center gap-2 p-5 text-red-700"><AlertCircle size={18} />{error}</p>}
    {loading ? <div className="grid min-h-40 place-items-center text-[#10261e]/50"><Loader2 className="animate-spin" size={26} /></div>
      : report && report.rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="bg-[#f4f0e8] text-[#10261e]/60"><tr>{["Herkunft", "Reservierungen", "Gäste", "Bestätigt", "Gäste bestätigt", "Offen", "Storniert / No-Show"].map(head => <th key={head} scope="col" className="px-5 py-3 font-semibold">{head}</th>)}</tr></thead>
        <tbody className="divide-y divide-[#10261e]/10">{report.rows.map(row => <tr key={row.source}>
          <td className="px-5 py-3 font-semibold">{sourceLabel(row.source)}</td><td className="px-5 py-3">{row.reservations}</td><td className="px-5 py-3">{row.guests}</td>
          <td className="px-5 py-3 font-semibold text-[#1f6b3a]">{row.confirmed}</td><td className="px-5 py-3">{row.confirmedGuests}</td><td className="px-5 py-3">{row.pending}</td><td className="px-5 py-3">{row.cancelled}</td>
        </tr>)}</tbody>
        <tfoot className="border-t-2 border-[#10261e]/15 font-semibold"><tr><td className="px-5 py-3">Gesamt</td><td className="px-5 py-3">{report.totals.reservations}</td><td className="px-5 py-3">{report.totals.guests}</td><td className="px-5 py-3">{report.totals.confirmed}</td><td className="px-5 py-3">{report.totals.confirmedGuests}</td><td className="px-5 py-3">{report.totals.pending}</td><td className="px-5 py-3">{report.totals.cancelled}</td></tr></tfoot>
      </table></div>
      : <div className="p-8 text-center text-sm text-[#10261e]/50">Noch keine Reservierungen in diesem Zeitraum{campaign ? ` für „${campaign}“` : ""}.</div>}
  </section>;
}
