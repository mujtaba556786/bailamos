"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

type LogRow = { id: number; created_at: string; result: string; detail: string | null; reservation_id: string; short_code: string | null; customer_name: string | null; date: string | null };
type State = { autoSend?: boolean; log?: LogRow[]; error?: string };

const results: Record<string, string> = { sent: "Gesendet", failed: "Fehlgeschlagen", sending: "Unklar (abgebrochen)" };

async function request(init?: RequestInit) {
  const response = await fetch("/api/admin/newsletter/feedback", init);
  const result = await response.json() as State;
  if (!response.ok) throw new Error(result.error || "Feedback-E-Mails konnten nicht geladen werden.");
  return result;
}

// E-Mail tab: switch for the automatic feedback email and the log of everything it sent.
export function AdminFeedback() {
  const [autoSend, setAutoSend] = useState<boolean | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let isCurrent = true;
    request()
      .then(result => { if (isCurrent) { setAutoSend(result.autoSend === true); setLog(result.log || []); } })
      .catch(cause => { if (isCurrent) setError(cause instanceof Error ? cause.message : "Feedback-E-Mails konnten nicht geladen werden."); });
    return () => { isCurrent = false };
  }, []);

  async function toggle() {
    if (saving || autoSend === null) return;
    const next = !autoSend;
    if (next && !window.confirm("Ab jetzt täglich um 10:00 Uhr Feedback-E-Mails an Gäste von gestern senden, die zugestimmt haben?")) return;
    setSaving(true);
    setError("");
    try {
      const result = await request({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ autoSend: next }) });
      setAutoSend(result.autoSend === true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Speichern fehlgeschlagen."); }
    finally { setSaving(false); }
  }

  return <section className="mt-6 overflow-hidden rounded-[2rem] bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#10261e]/10 p-5">
      <div className="max-w-2xl"><h2 className="font-display text-2xl">Feedback-E-Mails</h2><p className="mt-1 text-sm leading-6 text-[#10261e]/65">Täglich um 10:00 Uhr an Gäste von gestern, die bei der Reservierung zugestimmt haben. Jeder Gast wird nur einmal um eine Bewertung gebeten.</p></div>
      <button type="button" role="switch" aria-checked={autoSend === true} disabled={autoSend === null || saving} onClick={toggle} className="inline-flex min-h-11 items-center gap-3 text-left text-sm font-semibold disabled:opacity-50">
        <span aria-hidden="true" className={`relative h-7 w-12 shrink-0 rounded-full transition ${autoSend ? "bg-[#1f6b3a]" : "bg-[#10261e]/25"}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${autoSend ? "left-6" : "left-1"}`} /></span>
        <span>Feedback-E-Mails automatisch senden: {autoSend === null ? "…" : autoSend ? "An" : "Aus"}</span>{saving && <Loader2 className="animate-spin" size={16} />}
      </button>
    </div>
    {error && <p role="alert" className="p-5 text-sm text-red-700">{error}</p>}
    {log.length ? <div className="max-h-96 overflow-auto"><table className="w-full min-w-[640px] text-left text-sm">
      <thead className="bg-[#f4f0e8] text-[#10261e]/65"><tr>{["Gesendet am", "Gast", "Reservierung", "Besuch am", "Ergebnis"].map(head => <th key={head} scope="col" className="px-5 py-3 font-semibold">{head}</th>)}</tr></thead>
      <tbody className="divide-y divide-[#10261e]/10">{log.map(row => <tr key={row.id}>
        <td className="px-5 py-3">{new Date(row.created_at).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })}</td>
        <td className="px-5 py-3 font-semibold">{row.customer_name || "–"}</td>
        <td className="px-5 py-3">{row.short_code || row.reservation_id}</td>
        <td className="px-5 py-3">{row.date ? row.date.split("-").reverse().join(".") : "–"}</td>
        <td className={`px-5 py-3 ${row.result === "sent" ? "" : "font-semibold text-red-700"}`}>{results[row.result] || row.result}{row.detail ? `: ${row.detail}` : ""}</td>
      </tr>)}</tbody>
    </table></div> : !error && <div className="p-8 text-center text-sm text-[#10261e]/65">Noch keine Feedback-E-Mail gesendet.</div>}
  </section>;
}
