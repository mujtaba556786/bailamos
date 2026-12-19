"use client";
// "Datum/Uhrzeit ändern" in the reservation details: date, time, guests and table of an open or confirmed booking.
// A table that is already taken shows a warning with the other booking; saving stays possible.
import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { berlinDate } from "../lib/booking-policy";
import { AdminConfirmDialog } from "./admin-confirm-dialog";

type Reservation = { id: string; version: number; date: string; time: string; guest_count: number; table_id: string; customer_email: string };
type Options = { times: string[]; tables: { id: string; name: string; capacity: number }[]; conflicts: { id: string; code: string; name: string; time: string; guests: number }[]; notice: string };
type Saved = { date: string; mail?: { sent: boolean; reason?: string } };
const API = "/api/admin/reservations/reschedule";
const field = "min-h-12 w-full rounded-xl border border-[#10261e]/20 bg-white px-3 text-base font-normal text-[#10261e]";

async function call<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options), result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error || "Die Anfrage ist fehlgeschlagen.");
  return result;
}

export function AdminReschedule({ reservation, disabled, onSaved }: { reservation: Reservation; disabled?: boolean; onSaved: (saved: Saved) => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(""), [time, setTime] = useState(""), [guests, setGuests] = useState(""), [table, setTable] = useState("");
  const [notify, setNotify] = useState(false);
  const [options, setOptions] = useState<Options | null>(null);
  // The choice the shown options belong to: saving waits until the conflict check for the current choice is back.
  const [checked, setChecked] = useState("");
  const choice = new URLSearchParams({ id: reservation.id, date, time, table }).toString();
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState("");

  function start() {
    setDate(reservation.date); setTime(reservation.time); setGuests(String(reservation.guest_count)); setTable(reservation.table_id || "");
    setNotify(false); setOptions(null); setError(""); setDone(""); setOpen(true);
  }

  // Loads start times, tables and possible conflicts whenever date, time or table change. Late answers are ignored.
  useEffect(() => {
    if (!open || !date) return;
    let current = true;
    call<Options>(`${API}?${choice}`)
      .then((result) => { if (current) { setOptions(result); setChecked(choice); setError(""); } })
      .catch((cause) => { if (current) { setOptions(null); setError(cause instanceof Error ? cause.message : "Zeiten konnten nicht geladen werden."); } });
    return () => { current = false; };
  }, [open, date, choice]);

  async function save() {
    setBusy(true); setError("");
    try {
      const saved = await call<Saved>(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: reservation.id, version: reservation.version, date, time, guests: Number(guests), tableId: table || null, notifyGuest: notify }) });
      setOpen(false);
      setDone(saved.mail ? (saved.mail.sent ? "Gespeichert. Der Gast wurde per E-Mail informiert." : `Gespeichert, aber die E-Mail an den Gast ist fehlgeschlagen${saved.mail.reason ? ` (${saved.mail.reason})` : ""}. Bitte rufen Sie den Gast an.`) : "Gespeichert. Der Gast wurde nicht informiert.");
      await onSaved(saved);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Änderung konnte nicht gespeichert werden."); }
    finally { setBusy(false); }
  }

  const timeOk = Boolean(options?.times.includes(time)), guestCount = Number(guests);
  const ready = Boolean(options) && checked === choice && timeOk && Number.isInteger(guestCount) && guestCount >= 1 && guestCount <= 24;
  const conflicts = options?.conflicts ?? [];

  return <div className="mt-7 border-t border-[#10261e]/10 pt-6">
    <button type="button" disabled={disabled} onClick={start} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#10261e]/25 px-5 text-sm font-semibold hover:bg-[#fff8ec] disabled:opacity-50"><CalendarClock size={17} aria-hidden="true"/>Datum/Uhrzeit ändern</button>
    {done && <p role="status" className="mt-3 text-sm text-[#10261e]/75">{done}</p>}
    <AdminConfirmDialog open={open} title="Datum/Uhrzeit ändern" confirmLabel={conflicts.length ? "Trotzdem speichern" : "Speichern"} busy={busy} confirmDisabled={!ready} onConfirm={() => void save()} onCancel={() => setOpen(false)}>
      <div className="grid gap-4 text-[#10261e] sm:grid-cols-2">
        <label className="grid gap-1 font-semibold">Datum<input type="date" min={berlinDate()} value={date} onChange={(event) => setDate(event.target.value)} className={field}/></label>
        <label className="grid gap-1 font-semibold">Uhrzeit<select value={timeOk ? time : ""} onChange={(event) => setTime(event.target.value)} className={field}>
          {!timeOk && <option value="" disabled>{options && !options.times.length ? "Keine Zeiten" : "Bitte wählen"}</option>}
          {options?.times.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
        </select></label>
        <label className="grid gap-1 font-semibold">Gäste<input type="number" inputMode="numeric" min={1} max={24} value={guests} onChange={(event) => setGuests(event.target.value)} className={field}/></label>
        <label className="grid gap-1 font-semibold">Tisch<select value={table} onChange={(event) => setTable(event.target.value)} className={field}>
          <option value="">Ohne Tisch</option>
          {options?.tables.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </div>
      {options && !options.times.length && <p className="mt-4 text-[#10261e]">An diesem Tag gibt es keine Zeiten mehr (geschlossen oder schon vorbei).</p>}
      {conflicts.length > 0 && <div role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-amber-900"><strong>Dieser Tisch ist schon vergeben:</strong><ul className="mt-1">{conflicts.map((item) => <li key={item.id}>{item.time} Uhr · {item.name} · {item.guests} {item.guests === 1 ? "Gast" : "Gäste"} · {item.code}</li>)}</ul></div>}
      {options?.notice && <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-amber-900">{options.notice}</p>}
      <label className="mt-4 flex items-center gap-3 font-semibold text-[#10261e]"><input type="checkbox" checked={notify} disabled={!reservation.customer_email} onChange={(event) => setNotify(event.target.checked)} className="h-5 w-5"/>Gast per E-Mail informieren</label>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-red-700">{error}</p>}
    </AdminConfirmDialog>
  </div>;
}
