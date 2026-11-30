"use client";
// Reminder on the Reservierungen tab (owner key only): shows when bookings are older than 3 months
// and still hold contact data, with one button to clear them. Hidden when nothing is due.
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { AdminConfirmDialog } from "./admin-confirm-dialog";
import { retentionReminderText, type RetentionStatus } from "../lib/reservation-retention-ui";

async function fetchStatus(adminKey: string): Promise<RetentionStatus | null> {
  try {
    const response = await fetch("/api/admin/retention", { headers: { "x-admin-key": adminKey } });
    return response.ok ? await response.json() as RetentionStatus : null;
  } catch { return null; } // reminder is optional; the tab works without it
}

export function AdminRetentionReminder({ adminKey }: { adminKey: string }) {
  const [status, setStatus] = useState<RetentionStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    void fetchStatus(adminKey).then((next) => { if (alive && next) setStatus(next); });
    return () => { alive = false; };
  }, [adminKey]);

  async function run() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/retention", { method: "POST", headers: { "x-admin-key": adminKey } });
      const result = await response.json() as RetentionStatus & { error?: string };
      if (!response.ok) throw new Error(result.error || "Löschen fehlgeschlagen.");
      setMessage(`${result.anonymised} ${result.anonymised === 1 ? "Reservierung" : "Reservierungen"} bereinigt.`);
      setConfirming(false);
      setStatus(await fetchStatus(adminKey));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Löschen fehlgeschlagen.");
    } finally { setBusy(false); }
  }

  const text = status ? retentionReminderText(status) : null;
  if (!text && !message) return null;
  return (
    <section aria-label="Datenschutz-Erinnerung" className="mt-7 flex flex-col gap-4 rounded-[2rem] border border-[#2f6b47]/30 bg-[#eef6f0] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex items-start gap-3">
        <ShieldCheck size={22} className="mt-0.5 shrink-0 text-[#2f6b47]" aria-hidden="true" />
        <div>
          <p className="font-semibold">{text ? text.title : "Datenschutz erledigt"}</p>
          <p className="mt-1 text-sm text-[#10261e]/70">{text ? text.detail : message}</p>
          {error && <p role="alert" className="mt-2 text-sm font-semibold text-[#a52520]">{error}</p>}
        </div>
      </div>
      {text && <button type="button" onClick={() => { setError(""); setConfirming(true); }} className="min-h-11 shrink-0 rounded-full bg-[#2f6b47] px-5 text-sm font-semibold text-white hover:bg-[#25573a]">Kontaktdaten jetzt löschen</button>}
      <AdminConfirmDialog open={confirming} title="Alte Kontaktdaten löschen?" confirmLabel="Jetzt löschen" danger busy={busy} onConfirm={() => void run()} onCancel={() => setConfirming(false)}>
        <p>{text?.confirm}</p>
        <p className="mt-2">Das kann nicht rückgängig gemacht werden. Datum, Uhrzeit, Personenzahl und Status bleiben für die Statistik erhalten.</p>
        {error && <p role="alert" className="mt-2 font-semibold text-[#a52520]">{error}</p>}
      </AdminConfirmDialog>
    </section>
  );
}
