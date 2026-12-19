"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Download, Loader2, Search } from "lucide-react";
import { AdminFeedback } from "./admin-feedback";
import { addDays, berlinDate } from "../lib/booking-policy";

type Subscriber = {
  email: string;
  name: string;
  status: "pending" | "subscribed" | "unsubscribed";
  consent_source: string;
  created_at: string;
  confirmed_at: string | null;
  updated_at: string;
};

const labels: Record<Subscriber["status"], string> = {
  subscribed: "Bestätigt",
  pending: "Noch nicht bestätigt",
  unsubscribed: "Abgemeldet",
};
const sources: Record<string, string> = { website: "Website", reservation: "Reservierung (alt)" };

function germanDateTime(value: string | null) {
  return value ? new Date(value).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" }) : "–";
}

function csvCell(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

type Campaign = { id: string; subject: string | null; status: string; intended: number | null; sent: number; failed: number; created_at: string; finished_at: string | null; legacy: boolean };
type CampaignSummary = { id: string; subject: string; audience?: string; status: "sending" | "paused" | "done" | "cancelled"; intended: number; sent: number; failed: number; remaining: number; skipped: number; lastError: string | null; processed?: number };
type SendResult = { error?: string; code?: string; campaign?: CampaignSummary; recipients?: number; duplicate?: { id: string; createdAt: string; sent: number } | null; active?: CampaignSummary | null; confirmed?: number; visited?: number; dryRun?: boolean };

const campaignStatus: Record<string, string> = { sending: "Wird gesendet", paused: "Pausiert", done: "Fertig", cancelled: "Abgebrochen" };

// The text shown after (or during) a send: always sent, failed and still open.
export function campaignMessage(campaign: CampaignSummary) {
  const counts = `${campaign.sent} gesendet, ${campaign.failed} fehlgeschlagen`;
  const skipped = campaign.skipped ? `, ${campaign.skipped} übersprungen (abgemeldet${campaign.audience === "visited" ? ", storniert oder bereits angefragt" : ""})` : "";
  if (campaign.status === "done") return `Fertig: ${counts}${skipped} (von ${campaign.intended}).`;
  if (campaign.status === "cancelled") return `Abgebrochen: ${counts}${skipped}, ${campaign.remaining} nicht gesendet.`;
  if (campaign.status === "paused") return `Pausiert – Versandlimit des E-Mail-Anbieters erreicht: ${counts}, ${campaign.remaining} offen. Bitte in ca. 60 Minuten „Fortsetzen“ klicken; niemand erhält die E-Mail doppelt.`;
  return `Wird gesendet … ${counts}, ${campaign.remaining} offen (von ${campaign.intended}).`;
}

export function AdminNewsletter({ adminKey }: { adminKey: string }) {
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [active, setActive] = useState<CampaignSummary | null>(null);
  const [dryRun, setDryRun] = useState(false);

  useEffect(() => {
    if (!adminKey) return;
    let isCurrent = true;
    Promise.all([
      fetch("/api/admin/newsletter").then(async response => {
        const result = await response.json() as { error?: string; subscribers?: Subscriber[]; campaigns?: Campaign[] };
        if (!response.ok) throw new Error(result.error || "Abonnenten konnten nicht geladen werden.");
        return result;
      }),
      fetch("/api/admin/newsletter/send").then(async response => response.ok ? await response.json() as SendResult : {}),
    ])
      .then(([list, state]) => {
        if (!isCurrent) return;
        setSubscribers(list.subscribers || []);
        setCampaigns(list.campaigns || []);
        setActive(state.active ?? null);
        setDryRun(Boolean(state.dryRun));
      })
      .catch(cause => { if (isCurrent) setError(cause instanceof Error ? cause.message : "Abonnenten konnten nicht geladen werden."); })
      .finally(() => { if (isCurrent) setLoading(false); });
    return () => { isCurrent = false };
  }, [adminKey, reloadTick]);

  // Reloads the list and history after a send; the first load runs on mount.
  function reload() {
    setLoading(true);
    setError("");
    setReloadTick(tick => tick + 1);
  }

  const counts = useMemo(() => ({
    subscribed: subscribers.filter(item => item.status === "subscribed").length,
    pending: subscribers.filter(item => item.status === "pending").length,
    unsubscribed: subscribers.filter(item => item.status === "unsubscribed").length,
  }), [subscribers]);

  const shown = useMemo(() => subscribers.filter(item =>
    (!statusFilter || item.status === statusFilter) &&
    `${item.name} ${item.email}`.toLowerCase().includes(query.trim().toLowerCase())
  ), [subscribers, query, statusFilter]);

  // Exports the rows currently shown, so a filtered list can be downloaded too.
  function downloadCsv() {
    const header = ["Name", "E-Mail", "Status", "Quelle", "Angemeldet am", "Bestätigt am"];
    const lines = shown.map(item => [item.name, item.email, labels[item.status], sources[item.consent_source] || item.consent_source, germanDateTime(item.created_at), germanDateTime(item.confirmed_at)].map(csvCell).join(";"));
    const blob = new Blob([[header.map(csvCell).join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `newsletter-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  // Event email: a test goes to one address; a campaign goes to all confirmed subscribers in small batches.
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [testTo, setTestTo] = useState("info@bailamos-waldcafe.de");
  const [mailStatus, setMailStatus] = useState("");
  const [mailBusy, setMailBusy] = useState(false);
  // A ref, not only state: two quick clicks happen before React re-renders the disabled button.
  const busyRef = useRef(false);

  // Recipients: all confirmed subscribers, or guests with a visit in a date range (a review request, once per person).
  const yesterday = addDays(berlinDate(), -1);
  const [audience, setAudience] = useState<"all" | "visited">("all");
  const [visitFrom, setVisitFrom] = useState(() => addDays(berlinDate(), -7));
  const [visitTo, setVisitTo] = useState(yesterday);
  const [visited, setVisited] = useState<{ key: string; count?: number; error?: string }>({ key: "" });
  const visitKey = `${visitFrom}|${visitTo}|${reloadTick}`;
  const visitedCount = visited.key === visitKey ? visited.count : undefined;
  const choice = audience === "visited" ? { audience, from: visitFrom, to: visitTo } : {};

  useEffect(() => {
    if (audience !== "visited") return;
    let isCurrent = true;
    fetch(`/api/admin/newsletter/send?${new URLSearchParams({ audience, from: visitFrom, to: visitTo })}`)
      .then(async response => {
        const result = await response.json() as SendResult;
        if (!response.ok) throw new Error(result.error);
        if (isCurrent) setVisited({ key: visitKey, count: result.visited ?? 0 });
      })
      .catch(cause => { if (isCurrent) setVisited({ key: visitKey, error: cause instanceof Error && cause.message ? cause.message : "Die Anzahl konnte nicht geladen werden." }); });
    return () => { isCurrent = false };
  }, [audience, visitFrom, visitTo, visitKey]);

  async function post(payload: Record<string, unknown>) {
    const response = await fetch("/api/admin/newsletter/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json() as SendResult;
    if (!response.ok) throw Object.assign(new Error(result.error || "Die E-Mail konnte nicht gesendet werden."), { result });
    return result;
  }

  async function exclusive(task: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setMailBusy(true);
    try { await task(); }
    catch (cause) { setMailStatus(cause instanceof Error ? cause.message : "Versand fehlgeschlagen."); }
    finally { busyRef.current = false; setMailBusy(false); }
  }

  function sendTest() {
    return exclusive(async () => {
      setMailStatus("Testmail wird gesendet …");
      await post({ mode: "test", to: testTo, subject, body });
      setMailStatus(`Testmail gesendet an ${testTo}. Bitte prüfen Sie das Postfach.`);
    });
  }

  // Sends batch after batch until the campaign is done, paused (provider limit) or another window is sending it.
  async function runCampaign(id: string) {
    for (;;) {
      const { campaign } = await post({ mode: "continue", campaignId: id });
      if (!campaign) break;
      setMailStatus(campaignMessage(campaign));
      setActive(campaign.status === "sending" || campaign.status === "paused" ? campaign : null);
      if (campaign.status !== "sending") break;
      if (!campaign.processed) { setMailStatus(`${campaignMessage(campaign)} Diese Aussendung wird gerade in einem anderen Fenster gesendet.`); break; }
    }
    reload();
  }

  function sendToAll() {
    return exclusive(async () => {
      setMailStatus("Empfänger werden gezählt …");
      // Live numbers from the server, not the count from when the page was loaded.
      const preview = await post({ mode: "preview", subject, body, ...choice });
      if (preview.active) { setActive(preview.active); setMailStatus("Es gibt noch eine offene Aussendung. Bitte zuerst fortsetzen oder abbrechen."); return; }
      if (!preview.recipients) { setMailStatus(audience === "visited" ? "In diesem Zeitraum gibt es keine passenden Gäste (oder alle wurden schon angefragt)." : "Es gibt noch keine bestätigten Abonnenten."); return; }
      let override = false;
      if (preview.duplicate) {
        const when = germanDateTime(preview.duplicate.createdAt);
        if (!window.confirm(`Achtung: Diese E-Mail wurde am ${when} bereits an ${preview.duplicate.sent} Empfänger gesendet.\n\nTrotzdem erneut senden?`)) { setMailStatus("Nicht gesendet."); return; }
        override = true;
      }
      if (!window.confirm(`Diese E-Mail jetzt an ${preview.recipients} ${audience === "visited" ? "Gäste mit Besuch" : "bestätigte Abonnenten"} senden?${dryRun ? "\n\n(Testmodus: es wird nichts wirklich versendet.)" : ""}`)) { setMailStatus("Nicht gesendet."); return; }
      const { campaign } = await post({ mode: "start", subject, body, override, ...choice });
      if (!campaign) return;
      setActive(campaign);
      setMailStatus(campaignMessage(campaign));
      await runCampaign(campaign.id);
    });
  }

  function resumeActive() {
    if (!active) return;
    const id = active.id;
    return exclusive(() => runCampaign(id));
  }

  function cancelActive() {
    if (!active || !window.confirm(`Aussendung „${active.subject}“ abbrechen? ${active.remaining} Empfänger erhalten sie dann nicht.`)) return;
    const id = active.id;
    return exclusive(async () => {
      const { campaign } = await post({ mode: "cancel", campaignId: id });
      if (campaign) setMailStatus(campaignMessage(campaign));
      setActive(null);
      reload();
    });
  }

  return <div className="mx-auto max-w-7xl px-4 py-7 sm:px-8 lg:py-10">
    <section className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
      <div><p className="eyebrow">E-Mail</p><h1 className="font-display mt-2 text-4xl sm:text-5xl">E-Mail</h1><p className="mt-2 text-base text-[#10261e]/55">Abonnenten verwalten und Nachrichten senden</p></div>
      <button onClick={downloadCsv} disabled={!shown.length} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[#10261e]/15 bg-white px-4 text-sm font-semibold hover:bg-[#fff8ec] disabled:opacity-40"><Download size={17} /> Als Tabelle (CSV) speichern</button>
    </section>

    {dryRun && <p role="status" className="mt-6 rounded-2xl bg-[#fff0d6] p-4 text-sm font-semibold text-[#8a5a12]">Testmodus (NEWSLETTER_DRY_RUN): Aussendungen werden nur protokolliert, nicht versendet.</p>}

    <section className="mt-6 rounded-[2rem] bg-white p-5 shadow-sm sm:p-7">
      <h2 className="font-display text-2xl">Event-E-Mail senden</h2>
      <p className="mt-1 text-sm text-[#10261e]/55">Die Nachricht geht nur an Personen, die zugestimmt haben. Jede E-Mail enthält einen Abmelde-Link. An alle senden können nur Administratoren.</p>
      {active && <div className="mt-5 rounded-2xl border border-[#c68a3b]/40 bg-[#fff8ec] p-4 text-sm">
        <p className="font-semibold">Offene Aussendung: „{active.subject}“ – {campaignStatus[active.status] || active.status}</p>
        <p className="mt-1 text-[#10261e]/70">{active.sent} gesendet, {active.failed} fehlgeschlagen, {active.remaining} offen (von {active.intended}).</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button onClick={resumeActive} disabled={mailBusy} className="min-h-11 rounded-full bg-[#10261e] px-5 text-sm font-semibold text-white disabled:opacity-40">{mailBusy ? <Loader2 className="inline animate-spin" size={16} /> : "Fortsetzen"}</button>
          <button onClick={cancelActive} disabled={mailBusy} className="min-h-11 rounded-full border border-[#10261e]/20 px-5 text-sm font-semibold disabled:opacity-40">Abbrechen</button>
        </div>
      </div>}
      <div className="mt-5 grid gap-4">
        <label className="grid gap-1 text-sm font-semibold">Betreff<input value={subject} onChange={e => setSubject(e.target.value)} maxLength={150} placeholder="z. B. Mezcal-Abend am 18. November" className="min-h-11 rounded-xl border border-[#10261e]/15 px-4 text-base font-normal" /></label>
        <label className="grid gap-1 text-sm font-semibold">Text (Absätze mit einer Leerzeile trennen)<textarea value={body} onChange={e => setBody(e.target.value)} maxLength={10000} rows={8} className="rounded-xl border border-[#10261e]/15 px-4 py-3 text-base font-normal" /></label>
        <fieldset className="grid gap-3 rounded-2xl bg-[#f4f0e8] p-4 text-sm">
          <legend className="sr-only">Empfänger</legend>
          <p className="font-semibold" aria-hidden="true">Empfänger</p>
          <label className="flex min-h-11 items-center gap-3"><input type="radio" name="audience" checked={audience === "all"} disabled={mailBusy} onChange={() => setAudience("all")} className="h-5 w-5" />Alle bestätigten Abonnenten ({counts.subscribed})</label>
          <label className="flex min-h-11 items-center gap-3"><input type="radio" name="audience" checked={audience === "visited"} disabled={mailBusy} onChange={() => setAudience("visited")} className="h-5 w-5" />Gäste mit Besuch</label>
          {audience === "visited" && <div className="grid gap-3">
            <div className="flex flex-wrap gap-3">
              <label className="grid gap-1 font-semibold">Besuch von<input type="date" value={visitFrom} max={yesterday} disabled={mailBusy} onChange={e => setVisitFrom(e.target.value)} className="min-h-11 rounded-xl border border-[#10261e]/15 bg-white px-4 text-base font-normal" /></label>
              <label className="grid gap-1 font-semibold">bis<input type="date" value={visitTo} max={yesterday} disabled={mailBusy} onChange={e => setVisitTo(e.target.value)} className="min-h-11 rounded-xl border border-[#10261e]/15 bg-white px-4 text-base font-normal" /></label>
            </div>
            <p role="status" className="font-semibold">{visited.key === visitKey && visited.error ? visited.error : visitedCount === undefined ? "Empfänger werden gezählt …" : `${visitedCount} Empfänger`}</p>
            <p className="leading-6 text-[#10261e]/65">Nur Gäste, die bei der Reservierung das Feedback-Häkchen gesetzt haben. Nur für Bitten um Feedback oder eine Bewertung, nicht für Werbung. Jede Person wird nur einmal angeschrieben.</p>
          </div>}
        </fieldset>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm font-semibold">Testmail an<input value={testTo} onChange={e => setTestTo(e.target.value)} type="email" className="min-h-11 rounded-xl border border-[#10261e]/15 px-4 text-base font-normal" /></label>
          <button onClick={sendTest} disabled={mailBusy || !subject.trim() || !body.trim()} className="min-h-11 rounded-full border border-[#10261e]/20 px-5 text-sm font-semibold hover:bg-[#fff8ec] disabled:opacity-40">Testmail senden</button>
          <button onClick={sendToAll} disabled={mailBusy || Boolean(active) || !subject.trim() || !body.trim() || (audience === "visited" && !visitedCount)} aria-busy={mailBusy} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#a52520] px-5 text-sm font-semibold text-white hover:bg-[#bf3029] disabled:opacity-40">{mailBusy && <Loader2 className="animate-spin" size={16} />}{mailBusy ? "Wird gesendet …" : audience === "visited" ? `An Gäste mit Besuch senden (${visitedCount ?? "…"})` : `An alle bestätigten senden (${counts.subscribed})`}</button>
        </div>
        {mailStatus && <p role="status" aria-live="polite" className="text-sm text-[#10261e]/70">{mailStatus}</p>}
      </div>
    </section>

    <AdminFeedback />

    <section className="mt-6 overflow-hidden rounded-[2rem] bg-white shadow-sm">
      <div className="border-b border-[#10261e]/10 p-5"><h2 className="font-display text-2xl">Gesendete E-Mails</h2><p className="mt-1 text-sm text-[#10261e]/55">Jede Aussendung mit Datum, geplanten, gesendeten und fehlgeschlagenen E-Mails</p></div>
      {campaigns.length ? <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="bg-[#f4f0e8] text-[#10261e]/60"><tr>{["Gesendet am", "Betreff", "Geplant", "Gesendet", "Fehlgeschlagen", "Status"].map(head => <th key={head} scope="col" className="px-5 py-3 font-semibold">{head}</th>)}</tr></thead>
        <tbody className="divide-y divide-[#10261e]/10">{campaigns.map(item => <tr key={item.id}>
          <td className="px-5 py-3">{germanDateTime(item.created_at)}</td>
          <td className="px-5 py-3 font-semibold">{item.subject || "(ohne Betreff)"}</td>
          <td className="px-5 py-3">{item.intended ?? "–"}</td>
          <td className="px-5 py-3">{item.sent}</td>
          <td className={`px-5 py-3 ${item.failed ? "font-semibold text-red-700" : ""}`}>{item.legacy ? "–" : item.failed}</td>
          <td className="px-5 py-3">{item.legacy ? "Fertig (alt, ohne Fehlerprotokoll)" : campaignStatus[item.status] || item.status}</td>
        </tr>)}</tbody>
      </table></div>
        : <div className="p-8 text-center text-sm text-[#10261e]/50">Noch keine E-Mail gesendet.</div>}
    </section>

    <section className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-3">
      {([["subscribed", "Bestätigt – erhalten Events"], ["pending", "Noch nicht bestätigt"], ["unsubscribed", "Abgemeldet"]] as const).map(([status, label]) => <button key={status} onClick={() => setStatusFilter(statusFilter === status ? "" : status)} className={`rounded-2xl p-5 text-left shadow-sm ${statusFilter === status ? "bg-[#10261e] text-white" : "bg-white"}`}><p className="text-3xl font-semibold">{counts[status]}</p><p className={`mt-1 text-sm ${statusFilter === status ? "text-white/70" : "text-[#10261e]/50"}`}>{label}</p></button>)}
    </section>

    <section className="mt-6 overflow-hidden rounded-[2rem] bg-white shadow-sm">
      <div className="border-b border-[#10261e]/10 p-5"><label className="flex min-h-12 items-center gap-3 rounded-xl bg-[#f4f0e8] px-4"><Search size={18} /><input value={query} onChange={e => setQuery(e.target.value)} aria-label="Abonnenten suchen" placeholder="Name oder E-Mail" className="min-w-0 flex-1 bg-transparent text-base outline-none" /></label></div>
      {error && <p role="alert" className="flex items-center gap-2 p-5 text-red-700"><AlertCircle size={18} />{error}</p>}
      {loading ? <div className="grid min-h-72 place-items-center text-[#10261e]/50"><Loader2 className="animate-spin" size={28} /></div>
        : shown.length ? <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-[#f4f0e8] text-[#10261e]/60"><tr>{["Name", "E-Mail", "Status", "Quelle", "Angemeldet", "Bestätigt"].map(head => <th key={head} scope="col" className="px-5 py-3 font-semibold">{head}</th>)}</tr></thead>
            <tbody className="divide-y divide-[#10261e]/10">
              {shown.map(item => <tr key={item.email} className="hover:bg-[#fff8ec]">
                <td className="px-5 py-3 font-semibold">{item.name}</td>
                <td className="px-5 py-3"><a href={`mailto:${item.email}`} className="underline-offset-4 hover:underline">{item.email}</a></td>
                <td className="px-5 py-3"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${item.status === "subscribed" ? "bg-[#e3f1e6] text-[#1f6b3a]" : item.status === "pending" ? "bg-[#fff0d6] text-[#8a5a12]" : "bg-[#f1f1f1] text-[#555]"}`}>{labels[item.status]}</span></td>
                <td className="px-5 py-3">{sources[item.consent_source] || item.consent_source}</td>
                <td className="px-5 py-3">{germanDateTime(item.created_at)}</td>
                <td className="px-5 py-3">{germanDateTime(item.confirmed_at)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        : <div className="grid min-h-72 place-items-center p-8 text-center"><div><p className="font-semibold">Noch keine Abonnenten</p><p className="mt-1 text-sm text-[#10261e]/50">Sobald sich jemand über die Website anmeldet, erscheint die Person hier.</p></div></div>}
    </section>

    <p className="mt-5 text-sm leading-6 text-[#10261e]/55">Nur „Bestätigt“ erhält Events und Angebote. „Noch nicht bestätigt“ hat den Bestätigungslink noch nicht angeklickt.</p>
  </div>;
}
