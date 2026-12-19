"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarDays, CalendarX, Check, ChevronLeft, ChevronRight, Clock3, KeyRound, Loader2, LogOut, Mail, MessageCircle, Phone, RefreshCw, Search, ShieldCheck, TableProperties, UserRound, Users, X } from "lucide-react";
import { berlinDate } from "../../lib/booking-policy";
import { AdminStatistics } from "../../components/admin-statistics";
import { AdminNewsletter } from "../../components/admin-newsletter";
import tables from "../../data/tables.json";
import { AdminContent } from "../../components/admin-content";
import { AdminMenu } from "../../components/admin-menu";
import { AdminOperations } from "../../components/admin-operations";
import { AdminClosedDays } from "../../components/admin-closed-days";
import { AdminBlockedPeriods } from "../../components/admin-blocked-periods";
import { AdminSeo } from "../../components/admin-seo";
import { AdminMarketingStudio } from "../../components/admin-marketing-studio";
import { AdminConfirmDialog } from "../../components/admin-confirm-dialog";
import { AdminSiteStatus } from "../../components/admin-site-status";
import { AdminRetentionReminder } from "../../components/admin-retention-reminder";
import { ADMIN_FEATURES, ADMIN_TAB_LABELS } from "../../lib/admin-tabs";
import { availableSteps, STATUS_LABELS, STATUS_TONES, filterChips, waitingLabel, occasionLabel, dietaryLabel } from "../../lib/admin-reservation-ui";
import { ReservationBadges, ReservationActions } from "../../components/admin-reservation-badges";
import { AdminReschedule } from "../../components/admin-reschedule";
import { AdminRequestCard } from "../../components/admin-request-card";

type Status = "pending"|"confirmed"|"declined"|"cancelled"|"arrived"|"seated"|"completed"|"no_show";
type Reservation = {
  id:string; short_code?:string|null; status:Status; version:number; date:string; time:string; guest_count:number; table_id:string;
  customer_name:string; customer_phone:string; customer_email:string; occasion:string; dietary:string; notes:string;
  newsletter_opt_in?:number; feedback_consent_at?:string|null; table_name?:string; created_at:string; updated_at?:string; change_reason?:string;
};
type Event = {previous_status:string|null;status:Status;actor:string;reason:string;version:number;created_at:string};
const labels:Record<Status,string>=STATUS_LABELS;
const tones=Object.fromEntries(Object.entries(STATUS_TONES).map(([status,tone])=>[status,tone.className])) as Record<Status,string>;
// Turns a German phone number (0151…, +49 151…, 0049…) into a wa.me link.
function whatsappLink(phone:string){let digits=phone.replace(/\D/g,"");if(digits.startsWith("00"))digits=digits.slice(2);else if(digits.startsWith("0"))digits=`49${digits.slice(1)}`;return `https://wa.me/${digits}`}
const nextStates:Record<Status,Status[]>={pending:["confirmed","declined","cancelled"],confirmed:["arrived","cancelled","no_show"],arrived:["seated","cancelled","no_show"],seated:["completed"],declined:[],cancelled:[],completed:[],no_show:[]};
const tableName=(id:string,name?:string)=>/^open-|^restaurant-choice$/.test(id)?"Ohne Tisch":name||tables.find(table=>table.id===id)?.area.de || id;
function localDate(date:string){return new Intl.DateTimeFormat("de-DE",{weekday:"long",day:"2-digit",month:"long",year:"numeric",timeZone:"Europe/Berlin"}).format(new Date(date+"T12:00:00Z"))}
function StatusBadge({status}:{status:Status}){return <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${tones[status]}`}>{labels[status]}</span>}

export default function Admin(){
  const [key,setKey]=useState("");
  const [draftKey,setDraftKey]=useState("");
  const [date,setDate]=useState(berlinDate());
  const [reservations,setReservations]=useState<Reservation[]>([]);
  const [selected,setSelected]=useState<Reservation|null>(null);
  const [events,setEvents]=useState<Event[]>([]);
  const [query,setQuery]=useState("");
  const [loading,setLoading]=useState(false);
  const [authorizing,setAuthorizing]=useState(false);
  const [error,setError]=useState("");
  const [reason,setReason]=useState("");
  const [pending,setPending]=useState<Reservation[]>([]);
  // Dialog for "Storniert" / "Abgelehnt": optional reason and the checkbox "Gast per E-Mail informieren".
  const [dialog,setDialog]=useState<{status:"declined"|"cancelled";target:Reservation;fromCard:boolean}|null>(null),[notify,setNotify]=useState(true);
  const [saving,setSaving]=useState(false);
  // Request cards: which card shows the decline reason, and an error shown on that card.
  const [cardError,setCardError]=useState<{id:string;message:string}|null>(null);
  // Which tabs this key may open (admin: all; staff: the tabs the admin ticked).
  const [access,setAccess]=useState<{tabs:string[];role?:string}>({tabs:[]});
  useEffect(()=>{if(!key)return;void (async()=>{try{const response=await fetch("/api/admin/me");const result=await response.json() as {tabs:string[];role?:string};if(response.ok)setAccess({tabs:result.tabs,role:result.role})}catch{}})()},[key]);
  // False until the server has said whether a login session exists (avoids flashing the login form on reload).
  const [sessionChecked,setSessionChecked]=useState(false);
  const [view,setView]=useState<"reservations"|"statistics"|"newsletter"|"content"|"menu"|"operations"|"seo"|"studio">("reservations");
  // Website-Inhalte reports unsaved changes, so switching admin tabs can ask first instead of losing them.
  const [contentDirty,setContentDirty]=useState(false),[pendingView,setPendingView]=useState<typeof view|null>(null);
  const openView=(next:typeof view)=>{if(view==="content"&&contentDirty&&next!=="content"){setPendingView(next);return}setView(next)};
  // Optional filters for the reservation list: an empty range means the single day above.
  const [rangeFrom,setRangeFrom]=useState(""),[rangeTo,setRangeTo]=useState(""),[statusFilter,setStatusFilter]=useState("");

  // The login lives in an HttpOnly session cookie (not readable here); /api/admin/me tells whether it is still valid.
  useEffect(()=>{void fetch("/api/admin/me").then(response=>{if(response.ok)setKey("session")}).catch(()=>{}).finally(()=>setSessionChecked(true));const requested=new URLSearchParams(window.location.search).get("view");if(requested==="studio"&&ADMIN_FEATURES.marketingStudio)setView("studio")},[]);

  const api=useCallback(async(url:string,options:RequestInit={})=>{
    const response=await fetch(url,{...options,headers:{...options.headers}});
    const result=await response.json() as {error?:string;reservations?:Reservation[];reservation?:Reservation;events?:Event[]};
    if(!response.ok)throw Object.assign(new Error(result.error||"Die Anfrage ist fehlgeschlagen."),{status:response.status});
    return result;
  },[]);

  const load=useCallback(async(chosenDate=date,accessKey=key)=>{
    if(!accessKey)return;
    setLoading(true);setError("");
    try{
      const scope=rangeFrom&&rangeTo?`from=${rangeFrom}&to=${rangeTo}`:`date=${chosenDate}`;
      const response=await fetch(`/api/admin/reservations?${scope}`);
      const result=await response.json() as {error?:string;reservations?:Reservation[]};
      if(!response.ok)throw Object.assign(new Error(result.error||"Reservierungen konnten nicht geladen werden."),{status:response.status});
      setReservations(result.reservations||[]);
    }catch(cause){
      if((cause as {status?:number}).status===401){setKey("");}
      setError(cause instanceof Error?cause.message:"Reservierungen konnten nicht geladen werden.");
    }finally{setLoading(false);setAuthorizing(false)}
  },[date,key,rangeFrom,rangeTo]);

  const loadPending=useCallback(async(accessKey=key)=>{
    if(!accessKey)return;
    try{const response=await fetch("/api/admin/reservations?pending=1");const result=await response.json() as {reservations?:Reservation[]};if(response.ok)setPending(result.reservations||[])}catch{}
  },[key]);

  useEffect(()=>{if(!key)return;void load(date,key);void loadPending(key);const timer=window.setInterval(()=>{void load(date,key);void loadPending(key)},30000);return()=>window.clearInterval(timer)},[key,date,load,loadPending]);

  async function signIn(event:React.FormEvent){
    event.preventDefault();setAuthorizing(true);setError("");
    try{
      // The key is sent once; the server answers with an HttpOnly session cookie and the key is forgotten here.
      const response=await fetch("/api/admin/session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({key:draftKey})});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error||"Zugang nicht möglich.");
      setDraftKey("");setKey("session");
    }catch(cause){setError(cause instanceof Error?cause.message:"Zugang nicht möglich.");}
    finally{setAuthorizing(false)}
  }

  // Opens a booking from an email link (/admin?reservation=ID) once the admin key is known.
  useEffect(()=>{const id=new URLSearchParams(window.location.search).get("reservation");if(!key||!id)return;void (async()=>{try{const result=await api(`/api/admin/reservations?id=${encodeURIComponent(id)}`);if(!result.reservation)return;setView("reservations");setDate(String(result.reservation.date));setSelected(result.reservation as Reservation);setEvents(result.events||[])}catch{}})()},[key]);

  function shiftDate(days:number){const next=new Date(`${date}T12:00:00`);next.setDate(next.getDate()+days);setDate(next.toLocaleDateString("sv-SE"));setSelected(null)}

  async function open(reservation:Reservation){
    setSelected(reservation);setEvents([]);setError("");setReason("");setDialog(null);
    try{const result=await api(`/api/admin/reservations?id=${encodeURIComponent(reservation.id)}`);setSelected(result.reservation||reservation);setEvents(result.events||[])}
    catch(cause){setError(cause instanceof Error?cause.message:"Details konnten nicht geladen werden.")}
  }

  // card: a request card in "Offene Anfragen" (same API call; the details panel stays as it is).
  async function updateStatus(status:Status,card?:Reservation){
    const target=card||selected;
    if(!target)return;
    setSaving(true);setError("");setCardError(null);
    try{
      await api("/api/admin/reservations",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:target.id,status,version:target.version,reason:reason.trim(),...(["declined","cancelled"].includes(status)?{notifyGuest:notify}:{})})});
      const next={...target,status,version:target.version+1,change_reason:reason.trim()};
      setReservations(current=>current.map(item=>item.id===next.id?next:item));setReason("");setDialog(null);setNotify(true);
      if(card){setPending(current=>current.filter(item=>item.id!==card.id));if(selected?.id===card.id)setSelected(next);void loadPending()}
      else{setSelected(next);await open(next)}
    }catch(cause){const message=cause instanceof Error?cause.message:"Status konnte nicht geändert werden.";if(card){setCardError({id:card.id,message});void loadPending()}else setError(message);await load()}
    finally{setSaving(false)}
  }

  // After "Datum/Uhrzeit ändern": show the new day, so the booking appears in its new slot.
  async function afterReschedule(next:{date:string}){
    if(!selected)return;
    void loadPending();
    if(next.date!==date&&!(rangeFrom&&rangeTo))setDate(next.date);else await load();
    await open(selected);
  }

  // "Erneut senden": the admin key sends the mail for the booking's current status again.
  async function resendMail(){
    if(!selected)return;
    setSaving(true);setError("");
    try{await api("/api/admin/reservations",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:selected.id,action:"resend-mail"})});await open(selected)}
    catch(cause){setError(cause instanceof Error?cause.message:"E-Mail konnte nicht gesendet werden.")}
    finally{setSaving(false)}
  }
  // "Abbestellen": the guest withdrew the consent to the feedback email (all bookings with this address).
  const [feedbackStop,setFeedbackStop]=useState(false);
  async function stopFeedback(){
    if(!selected)return;
    setSaving(true);setError("");
    try{await api("/api/admin/reservations/feedback",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:selected.id})});await open(selected)}
    catch(cause){setError(cause instanceof Error?cause.message:"Änderung konnte nicht gespeichert werden.")}
    finally{setSaving(false);setFeedbackStop(false)}
  }
  const latestMail=events.find(event=>event.actor==="system"&&event.reason.startsWith("E-Mail"));
  const shown=useMemo(()=>reservations.filter(item=>(!statusFilter||item.status===statusFilter)&&`${item.customer_name} ${item.customer_email} ${item.customer_phone} ${item.id} ${item.short_code||""}`.toLowerCase().includes(query.toLowerCase())),[reservations,query,statusFilter]);
  const active=reservations.filter(item=>!["declined","cancelled","completed","no_show"].includes(item.status));
  const counts={pending:reservations.filter(item=>item.status==="pending").length,confirmed:reservations.filter(item=>item.status==="confirmed").length,guests:active.reduce((sum,item)=>sum+item.guest_count,0)};

  if(!key&&!sessionChecked)return <main aria-busy="true" className="grid min-h-screen place-items-center bg-[#0b1712] text-[#f5e8d3]/60"><Loader2 className="animate-spin" size={28}/></main>;
  if(!key)return <main className="grid min-h-screen place-items-center bg-[#0b1712] px-5 text-[#f5e8d3]"><section className="w-full max-w-md rounded-[2rem] border border-[#c68a3b]/30 bg-white/5 p-7 shadow-2xl sm:p-9"><a href="/" className="flex items-center gap-3"><Image src="/bailamos-logo.jpg" width={52} height={52} alt="Bailamos" className="h-12 w-12 rounded-full object-cover"/><div><p className="font-display text-2xl">BAILAMOS</p><p className="text-sm text-white/45">Restaurantverwaltung</p></div></a><span className="mt-10 grid h-12 w-12 place-items-center rounded-full bg-[#d6a45f] text-[#10261e]"><ShieldCheck size={24}/></span><h1 className="font-display mt-5 text-4xl">Sicherer Zugang</h1><p className="mt-3 text-base leading-7 text-white/60">Geben Sie den Administrationsschlüssel ein. Er wird nicht im Browser gespeichert; die Anmeldung gilt 12 Stunden auf diesem Gerät.</p><form onSubmit={signIn} className="mt-7"><label className="grid gap-2 text-base">Administrationsschlüssel<div className="flex min-h-14 items-center gap-3 rounded-xl border border-white/15 bg-black/20 px-4"><KeyRound size={18} className="text-[#d6a45f]"/><input required type="password" autoComplete="current-password" value={draftKey} onChange={e=>setDraftKey(e.target.value)} className="min-w-0 flex-1 bg-transparent outline-none" /></div></label>{error&&<p role="alert" className="mt-4 rounded-xl bg-red-950/40 p-4 text-red-200">{error}</p>}<button disabled={authorizing} className="button-primary mt-6 w-full">{authorizing?<Loader2 className="animate-spin" size={18}/>:<KeyRound size={18}/>}Dashboard öffnen</button></form></section></main>;

  return <main className="min-h-screen bg-[#f4f0e8] text-[#10261e]">
    <header className="border-b border-[#10261e]/10 bg-[#0b1712] px-4 py-4 text-[#f5e8d3] sm:px-8">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-5"><a href="/" className="flex items-center gap-3"><Image src="/bailamos-logo.jpg" width={48} height={48} alt="Bailamos" className="h-11 w-11 rounded-full object-cover"/><div><p className="font-display text-xl">BAILAMOS</p><p className="text-xs text-white/45">{ADMIN_TAB_LABELS[view]}</p></div></a><button onClick={()=>{void fetch("/api/admin/session",{method:"DELETE"}).finally(()=>{setKey("");setReservations([])})}} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 px-4 text-sm text-white/70 hover:bg-white/10"><LogOut size={17}/> <span className="hidden sm:inline">Abmelden</span></button></div>
    </header>
    <AdminSiteStatus adminKey={key}/>
    <nav aria-label="Verwaltungsbereiche" className="border-b border-[#10261e]/10 bg-white px-4 sm:px-8"><div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{[["reservations","Reservierungen"],["statistics","Statistik"],["newsletter","E-Mail"],["content","Website-Inhalte"],["studio","Marketing Studio"],["menu","Speisekarte"],["operations","Kapazität & Einstellungen"],["seo","SEO & AI"]].filter(([id])=>access.tabs.includes(id)&&(id!=="studio"||ADMIN_FEATURES.marketingStudio)).map(([id,label])=><button key={id} onClick={()=>openView(id as typeof view)} aria-current={view===id?"page":undefined} className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-5 text-sm font-semibold ${view===id?"bg-[#10261e] text-white":"text-[#10261e]/60 hover:bg-[#f4f0e8]"}`}>{label}{id==="reservations"&&pending.length>0&&<span className="rounded-full bg-[#E8A33D] px-2 py-0.5 text-xs font-bold text-[#13241C]" aria-label={`${pending.length} offene Anfragen`}>{pending.length}</span>}</button>)}</div></nav>
    <AdminConfirmDialog open={pendingView!==null} title="Ungespeicherte Änderungen" confirmLabel="Trotzdem wechseln" cancelLabel="Hier bleiben" danger onConfirm={()=>{if(pendingView)setView(pendingView);setPendingView(null);setContentDirty(false)}} onCancel={()=>setPendingView(null)}><p>In „Website-Inhalte“ gibt es noch nicht veröffentlichte Änderungen. Beim Wechseln gehen sie verloren.</p></AdminConfirmDialog>
    <AdminConfirmDialog open={dialog!==null} title={dialog?.status==="cancelled"?"Reservierung stornieren":"Anfrage ablehnen"} confirmLabel={dialog?.status==="cancelled"?"Stornieren":"Ablehnen"} danger busy={saving} onConfirm={()=>{if(dialog)void updateStatus(dialog.status,dialog.fromCard?dialog.target:undefined)}} onCancel={()=>{setDialog(null);setReason("")}}>
      <label className="grid gap-2 font-semibold text-[#10261e]">Grund (optional)<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} rows={3} className="rounded-xl border bg-white px-4 py-3 font-normal"/><span className="text-xs font-normal text-[#10261e]/65">{reason.length}/500 · wird dem Gast in der E-Mail genannt</span></label>
      <label className="mt-4 flex items-center gap-3 font-semibold text-[#10261e]"><input type="checkbox" checked={notify} onChange={e=>setNotify(e.target.checked)} className="h-5 w-5"/>Gast per E-Mail informieren</label>
    </AdminConfirmDialog>
    <AdminConfirmDialog open={feedbackStop} title="Feedback-E-Mail abbestellen" confirmLabel="Abbestellen" busy={saving} onConfirm={()=>void stopFeedback()} onCancel={()=>setFeedbackStop(false)}><p>Der Gast bekommt nach dem Besuch keine Feedback-E-Mail. Das gilt für alle Reservierungen mit dieser E-Mail-Adresse und lässt sich hier nicht rückgängig machen.</p></AdminConfirmDialog>
    {view==="reservations"?<div className="mx-auto max-w-7xl px-4 py-7 sm:px-8 lg:py-10">
      <section className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><p className="eyebrow">Restaurantbetrieb</p><h1 className="font-display mt-2 text-4xl sm:text-5xl">Reservierungen</h1><p className="mt-2 text-base text-[#10261e]/55">{localDate(date)}</p></div><div className="flex flex-wrap items-center gap-2"><button onClick={()=>{setDate(berlinDate());setSelected(null)}} disabled={date===berlinDate()} className="min-h-12 rounded-xl border border-[#10261e]/15 bg-white px-4 text-sm font-semibold hover:bg-[#fff8ec] disabled:opacity-40">Heute</button><button onClick={()=>shiftDate(-1)} aria-label="Einen Tag zurück" className="grid h-12 w-12 place-items-center rounded-xl border border-[#10261e]/15 bg-white hover:bg-[#fff8ec]"><ChevronLeft size={18}/></button><label className="grid text-sm"><span className="sr-only">Datum</span><input type="date" value={date} onChange={e=>{setDate(e.target.value);setSelected(null)}} className="min-h-12 rounded-xl border border-[#10261e]/15 bg-white px-4 text-base"/></label><button onClick={()=>shiftDate(1)} aria-label="Einen Tag weiter" className="grid h-12 w-12 place-items-center rounded-xl border border-[#10261e]/15 bg-white hover:bg-[#fff8ec]"><ChevronRight size={18}/></button><button onClick={()=>load()} aria-label="Aktualisieren" className="grid h-12 w-12 place-items-center rounded-xl border border-[#10261e]/15 bg-white hover:bg-[#fff8ec]"><RefreshCw size={18} className={loading?"animate-spin":""}/></button></div></section>

      {access.role==="admin"&&key&&<AdminRetentionReminder adminKey={key}/>}
      <section aria-labelledby="open-requests" className="mt-7 rounded-[2rem] border-2 border-[#E8A33D] bg-[#fffaf0] p-4 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap items-center gap-3"><h2 id="open-requests" className="font-display text-3xl sm:text-4xl">Offene Anfragen</h2>{pending.length>0&&<span className="rounded-full bg-[#E8A33D] px-3 py-1 text-sm font-semibold text-[#13241C]">{waitingLabel(pending.length)}</span>}</div><p className="text-sm text-[#10261e]/60">Alle kommenden Tage, nach Datum sortiert</p></div>
        {pending.length?<div className="mt-5 grid gap-3">{pending.map(item=><AdminRequestCard key={item.id} item={item} today={berlinDate()} tableLabel={tableName(item.table_id,item.table_name)} saving={saving} declining={false} reason="" error={cardError?.id===item.id?cardError.message:""} onReasonChange={setReason} onAccept={()=>updateStatus("confirmed",item)} onDecline={()=>{setReason("");setNotify(true);setCardError(null);setDialog({status:"declined",target:item,fromCard:true})}} onCancelDecline={()=>{}} onConfirmDecline={()=>{}} onOpen={()=>{setDate(item.date);void open(item)}}/>)}</div>:<p className="mt-5 rounded-2xl bg-white p-6 text-center text-base text-[#10261e]/65">Alles erledigt – keine offenen Anfragen.</p>}
      </section>

      <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[[CalendarDays,String(reservations.length),"Reservierungen"],[AlertCircle,String(counts.pending),"Offen"],[Check,String(counts.confirmed),"Bestätigt"],[Users,String(counts.guests),"Erwartete Gäste"]].map(([Icon,value,label])=><div key={label as string} className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-sm"><Icon size={18} className="shrink-0 text-[#b8782e]"/><p className="text-2xl font-semibold">{value as string}</p><p className="text-sm leading-tight text-[#10261e]/60">{label as string}</p></div>)}
      </section>

      <section className="mt-6 grid min-h-[520px] overflow-hidden rounded-[2rem] bg-white shadow-sm lg:grid-cols-[.9fr_1.1fr]">
        <div className="border-b border-[#10261e]/10 lg:border-b-0 lg:border-r">
          <div className="space-y-3 border-b border-[#10261e]/10 p-5"><label className="flex min-h-12 items-center gap-3 rounded-xl bg-[#f4f0e8] px-4"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} aria-label="Reservierungen suchen" placeholder="Name, E-Mail, Telefon oder BLMS-Code" className="min-w-0 flex-1 bg-transparent text-base outline-none"/></label>
            <div role="group" aria-label="Status filtern" className="flex flex-wrap gap-2">{filterChips(reservations.map(item=>item.status)).map(chip=><button key={chip.value||"all"} type="button" onClick={()=>setStatusFilter(chip.value)} aria-pressed={statusFilter===chip.value} className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold ${statusFilter===chip.value?"border-[#10261e] bg-[#10261e] text-white":"border-[#10261e]/15 bg-white text-[#10261e] hover:bg-[#fff8ec]"}`}>{chip.label}<span className={`rounded-full px-2 text-xs ${statusFilter===chip.value?"bg-white/20":"bg-[#f4f0e8]"}`}>{chip.count}</span></button>)}</div>
            <div className="flex flex-wrap items-center gap-2 text-sm"><input type="date" aria-label="Von" value={rangeFrom} onChange={e=>setRangeFrom(e.target.value)} className="min-h-11 rounded-xl border border-[#10261e]/15 bg-white px-3"/><input type="date" aria-label="Bis" value={rangeTo} onChange={e=>setRangeTo(e.target.value)} className="min-h-11 rounded-xl border border-[#10261e]/15 bg-white px-3"/>{(rangeFrom||rangeTo||statusFilter)&&<button onClick={()=>{setRangeFrom("");setRangeTo("");setStatusFilter("")}} className="min-h-11 rounded-xl px-3 text-[#a52520] underline">Filter zurücksetzen</button>}</div>
            {rangeFrom&&rangeTo&&<p className="text-xs text-[#10261e]/55">Zeitraum {rangeFrom.split("-").reverse().join(".")} bis {rangeTo.split("-").reverse().join(".")} – das Datum oben wird dafür nicht verwendet.</p>}
          </div>
          {loading?<div className="grid min-h-72 place-items-center text-[#10261e]/50"><Loader2 className="animate-spin" size={28}/></div>:error&&!reservations.length?<div className="p-8 text-center"><AlertCircle className="mx-auto text-[#a52520]" size={30}/><p className="mt-4">{error}</p><button onClick={()=>load()} className="mt-4 text-[#a52520] underline">Erneut versuchen</button></div>:shown.length?<div className="divide-y divide-[#10261e]/10">{shown.map(item=><button key={item.id} onClick={()=>open(item)} className={`grid w-full grid-cols-[62px_1fr_auto] items-center gap-3 p-5 text-left transition hover:bg-[#fff8ec] ${selected?.id===item.id?"bg-[#fff8ec]":""}`}><strong className="text-lg">{item.time}</strong><span className="min-w-0"><span className="block truncate font-semibold">{item.customer_name}</span><span className="mt-1 block text-sm text-[#10261e]/60">{item.guest_count} Gäste · {tableName(item.table_id,item.table_name)}</span><ReservationBadges item={item}/></span><span className="flex items-center gap-2"><StatusBadge status={item.status}/><ChevronRight size={16} className="hidden text-[#10261e]/30 sm:block"/></span></button>)}</div>:<div className="grid min-h-72 place-items-center p-8 text-center"><div><CalendarDays className="mx-auto text-[#c68a3b]" size={32}/><p className="mt-4 font-semibold">Keine Reservierungen</p><p className="mt-1 text-sm text-[#10261e]/50">Für diesen Tag sind noch keine Anfragen vorhanden.</p></div></div>}
        </div>

        <div className={`${selected?"fixed inset-0 z-50 overflow-y-auto bg-white lg:static lg:z-auto":"hidden lg:grid"} lg:block`}>
          {!selected?<div className="grid h-full min-h-[520px] place-items-center p-8 text-center"><div><UserRound className="mx-auto text-[#c68a3b]" size={36}/><h2 className="font-display mt-4 text-3xl">Reservierung auswählen</h2><p className="mt-2 max-w-sm text-[#10261e]/50">Öffnen Sie links eine Reservierung, um Kontaktdaten, Wünsche und Aktionen zu sehen.</p></div></div>:<article className="p-5 sm:p-8">
            <div className="flex items-start justify-between gap-5"><div><StatusBadge status={selected.status}/><h2 className="font-display mt-3 text-4xl">{selected.customer_name}</h2><p className="mt-1 text-sm text-[#10261e]/45">{selected.short_code||selected.id}</p></div><button onClick={()=>setSelected(null)} aria-label="Details schließen" className="grid h-11 w-11 place-items-center rounded-full bg-[#f4f0e8]"><X size={20}/></button></div>
            <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3"><div className="rounded-xl bg-[#f4f0e8] p-4"><Clock3 size={18} className="text-[#b8782e]"/><strong className="mt-3 block">{selected.time} Uhr</strong><span className="text-sm text-[#10261e]/50">{selected.date}</span></div><div className="rounded-xl bg-[#f4f0e8] p-4"><Users size={18} className="text-[#b8782e]"/><strong className="mt-3 block">{selected.guest_count} Gäste</strong><span className="text-sm text-[#10261e]/50">{tableName(selected.table_id,selected.table_name)}</span></div><div className="col-span-2 rounded-xl bg-[#f4f0e8] p-4 sm:col-span-1"><TableProperties size={18} className="text-[#b8782e]"/><strong className="mt-3 block">{selected.newsletter_opt_in?"Ja":"Nein"}</strong><span className="text-sm text-[#10261e]/50">Newsletter-Wunsch</span></div></div>
            <div className="mt-7 border-t border-[#10261e]/10 pt-6"><h3 className="font-semibold">Kontakt</h3>{selected.customer_phone||selected.customer_email?<div className="mt-4 grid gap-3 sm:grid-cols-2"><a href={`tel:${selected.customer_phone}`} className="flex min-h-12 items-center gap-3 rounded-xl border px-4 hover:bg-[#fff8ec]"><Phone size={17}/><span className="truncate">{selected.customer_phone}</span></a><a href={`mailto:${selected.customer_email}`} className="flex min-h-12 items-center gap-3 rounded-xl border px-4 hover:bg-[#fff8ec]"><Mail size={17}/><span className="truncate">{selected.customer_email}</span></a><a href={whatsappLink(selected.customer_phone)} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center gap-3 rounded-xl border px-4 hover:bg-[#fff8ec]"><MessageCircle size={17}/><span className="truncate">WhatsApp öffnen</span></a></div>:<p className="mt-3 text-sm text-[#10261e]/60">Kontaktdaten wurden nach Ablauf der 3-monatigen Speicherfrist gelöscht (Datenschutz).</p>}</div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"><p><span className="text-[#10261e]/65">Feedback-E-Mail nach dem Besuch: </span><strong>{selected.feedback_consent_at?`Ja, zugestimmt am ${new Date(selected.feedback_consent_at).toLocaleDateString("de-DE",{timeZone:"Europe/Berlin"})}`:"Nein"}</strong></p>{selected.feedback_consent_at&&<button type="button" disabled={saving} onClick={()=>setFeedbackStop(true)} className="min-h-11 rounded-full border border-[#10261e]/25 px-5 text-sm font-semibold hover:bg-[#fff8ec] disabled:opacity-50">Abbestellen</button>}</div>
            <ReservationActions item={selected}/><div className="mt-7 border-t border-[#10261e]/10 pt-6"><h3 className="font-semibold">Wünsche und Hinweise</h3><dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-[#10261e]/45">Anlass</dt><dd className="mt-1 text-base">{occasionLabel(selected.occasion)||"Keine Angabe"}</dd></div><div><dt className="text-[#10261e]/45">Ernährung</dt><dd className="mt-1 text-base">{dietaryLabel(selected.dietary)||"Keine Angabe"}</dd></div><div className="sm:col-span-2"><dt className="text-[#10261e]/45">Notizen</dt><dd className="mt-1 whitespace-pre-wrap text-base">{selected.notes||"Keine Notizen"}</dd></div></dl></div>
            {["pending","confirmed"].includes(selected.status)&&<AdminReschedule key={selected.id} reservation={selected} disabled={saving} onSaved={afterReschedule}/>}
            {!!nextStates[selected.status].length&&<div className="mt-7 border-t border-[#10261e]/10 pt-6"><h3 className="font-semibold">Nächster Schritt</h3><div className="mt-4 flex flex-wrap gap-3">{availableSteps(nextStates[selected.status],selected.date,berlinDate()).filter(status=>!["declined","cancelled"].includes(status)).map(status=><button disabled={saving} key={status} onClick={()=>updateStatus(status)} className="min-h-11 rounded-full bg-[#10261e] px-5 text-sm font-semibold text-white disabled:opacity-50">{labels[status]}</button>)}{availableSteps(nextStates[selected.status],selected.date,berlinDate()).filter(status=>["declined","cancelled"].includes(status)).map(status=><button disabled={saving} key={status} onClick={()=>{setReason("");setNotify(true);setDialog({status:status as "declined"|"cancelled",target:selected,fromCard:false})}} className={`min-h-11 rounded-full border border-[#a52520]/35 px-5 text-sm font-semibold text-[#a52520] disabled:opacity-50 ${selected.status==="confirmed"&&selected.date>berlinDate()?"ml-auto":""}`}>{labels[status]}</button>)}{selected.status==="arrived"&&<button disabled={saving} onClick={()=>updateStatus("confirmed")} className="min-h-11 rounded-full border border-[#10261e]/25 px-5 text-sm font-semibold hover:bg-[#fff8ec] disabled:opacity-50">Zurück auf Bestätigt</button>}</div>{selected.date>berlinDate()&&["confirmed","arrived"].includes(selected.status)&&<p className="mt-3 text-sm text-[#10261e]/65">„Angekommen“ und „Nicht erschienen“ erscheinen am Tag der Reservierung.</p>}</div>}
            {error&&<p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-red-700">{error}</p>}
            <div className="mt-7 border-t border-[#10261e]/10 pt-6"><h3 className="font-semibold">Verlauf</h3>{events.length?<ol className="mt-4 space-y-4">{events.map((event,index)=>{const mail=(event.actor==="system"&&/^(Änderungs-)?E-Mail/.test(event.reason))||(event.actor==="owner"&&event.previous_status===event.status);return <li key={`${event.version}-${index}`} className="flex gap-3 text-sm"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#c68a3b]"/><div><p><strong>{mail?event.reason:labels[event.status]}</strong> · {event.actor==="customer"?"Gast":event.actor==="owner"?"Restaurant":"System"}</p>{!mail&&event.reason&&<p className="mt-1 text-[#10261e]/65">{event.reason}</p>}<p className="mt-1 text-xs text-[#10261e]/65">{new Date(event.created_at).toLocaleString("de-DE")}</p>{event===latestMail&&event.reason.startsWith("E-Mail fehlgeschlagen")&&access.role==="admin"&&<button type="button" disabled={saving} onClick={()=>void resendMail()} className="mt-2 min-h-11 rounded-full border border-[#10261e]/25 px-4 text-sm font-semibold disabled:opacity-50">Erneut senden</button>}</div></li>})}</ol>:<p className="mt-3 text-sm text-[#10261e]/45">Noch kein Verlauf verfügbar.</p>}</div>
          </article>}
        </div>
      </section>

      <AdminBlockedPeriods/>
      <details className="group mt-8 rounded-[2rem] bg-white shadow-sm">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 sm:px-7 [&::-webkit-details-marker]:hidden"><span className="flex items-center gap-2 font-display text-2xl"><CalendarX size={19} aria-hidden="true" className="text-[#a52520]"/>Online-Buchungen sperren</span><ChevronRight size={20} aria-hidden="true" className="transition group-open:rotate-90"/></summary>
        <div className="border-t border-[#10261e]/10 p-5 sm:p-7"><AdminClosedDays adminKey={key} embedded/></div>
      </details>
    </div>:view==="statistics"?<AdminStatistics adminKey={key}/>:view==="newsletter"?<AdminNewsletter adminKey={key}/>:view==="content"?<AdminContent adminKey={key} onDirtyChange={setContentDirty}/>:view==="studio"?<AdminMarketingStudio adminKey={key}/>:view==="menu"?<AdminMenu adminKey={key}/>:view==="operations"?<AdminOperations adminKey={key}/>:<AdminSeo adminKey={key}/>}
  </main>;
}
