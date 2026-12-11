import { env } from 'cloudflare:workers';
import { createBooking, digest } from '../../../lib/booking-service.ts';
import { bookingResponse, honeypotFilled, readBody, requireJson } from '../../../lib/booking-http.ts';
import { groupNoteText } from '../../../lib/booking-rules.ts';
import { displayPhone } from '../../../lib/guest-info';
import { slot, validateGuests, bookableTablesFor, serviceTimes, onlineMaxGuests, parseBooking, seatsFit } from '../../../lib/booking-policy.ts';
import { sendReservationMail } from '../../../lib/reservation-mail.ts';
import { sendTelegramAlert } from '../../../lib/telegram-alert.ts';
import { getSiteUrl } from '../../../lib/site-url.ts';
import { adminRateLimit } from '../../../lib/admin-rate-limit.ts';
import { getOperations } from '../../../lib/operations-config.ts';
import {getMarketingContent} from '../../../lib/marketing-content.ts';
import {openingActive} from '../../../lib/opening.ts';
import {BookingError} from '../../../lib/booking-policy.ts';
import {mergedRanges} from '../../../lib/blocked-periods.ts';
export async function GET(request: Request) {
  return bookingResponse(async () => {
    if (!env.DB) throw new Error('Missing DB');
    const {config}=await getOperations(env.DB),q = new URL(request.url).searchParams;
    const date = q.get('date') || '', time = q.get('time') || '', guests = Number(q.get('guests'));
    validateGuests(guests,config);
    if(!time){const now=new Date(),times=serviceTimes(date,now,config);
    // Temporary blocks: the blocked start times are listed separately with the merged ranges, so the form can say
    // "von 17:00 bis 19:00 keine Online-Reservierungen". Never bookable, and no reason is shared with guests.
    const dayBlocked=config.booking.blockedPeriods.some(p=>p.date===date);
    const blockedSlots=dayBlocked?serviceTimes(date,now,{...config,booking:{...config.booking,blockedPeriods:[]}}).filter(t=>!times.includes(t)):[];
    return {times,periodBlocked:blockedSlots.length>0,blockedSlots,blockedRanges:blockedSlots.length?mergedRanges(config.booking.blockedPeriods,date):[],blocked:config.restaurant.reservation.blockedDates.includes(date),blockedReason:(config.restaurant.reservation.blockedReasons as Record<string,string>|undefined)?.[date]||'',contact:{phone:config.restaurant.contact.phone,email:config.restaurant.contact.email},maxGuests:onlineMaxGuests(config),horizonDays:config.booking.horizonDays,guestLimit:config.restaurant.reservation.guestSelectLimit,largeGroupNote:{de:groupNoteText(config.restaurant.reservation.largeGroupNote.de,onlineMaxGuests(config),displayPhone(config.restaurant.contact.phone)),en:groupNoteText(config.restaurant.reservation.largeGroupNote.en,onlineMaxGuests(config),displayPhone(config.restaurant.contact.phone))}};}
    const interval = slot(date,time,new Date(),config);
    const rows = await env.DB.prepare(`SELECT DISTINCT table_id FROM reservations WHERE status IN ('pending','confirmed','arrived','seated') AND ((starts_at IS NOT NULL AND starts_at < ? AND ends_at > ?) OR (starts_at IS NULL AND julianday(date || ' ' || time) < julianday(? || ' ' || ?) + ? / 1440.0 AND julianday(? || ' ' || ?) < julianday(date || ' ' || time) + duration_minutes / 1440.0))`).bind(interval.endsAt,interval.startsAt,date,time,(interval.endsAt-interval.startsAt)/60,date,time).all<{table_id:string}>();
    const busy = new Set(rows.results.map(r=>r.table_id));
    const tables=bookableTablesFor(config).filter(t=>seatsFit(t,guests,config) && !busy.has(t.id));
    // No fixed table is free: the restaurant still takes the booking (see createBooking), so the times stay bookable.
    if(!tables.length)return {tables:[{id:'restaurant-choice'}],tableIds:['restaurant-choice']};
    return {tables,tableIds:tables.map(t=>t.id)};
  });
}
export async function POST(request: Request) {
  return bookingResponse(async () => {
    if (!env.DB) throw new Error('Missing DB');
    requireJson(request);
    if(openingActive((await getMarketingContent(env.DB)).content.opening))throw new BookingError(403,'OPENING_SOON','Online-Reservierungen sind noch nicht freigegeben. / Online reservations are not open yet.');
    const {config}=await getOperations(env.DB);
    const body = await readBody(request);
    if (honeypotFilled(body)) throw new BookingError(400,'INVALID_REQUEST','Die Anfrage konnte nicht verarbeitet werden. Bitte laden Sie die Seite neu.');
    const key = request.headers.get('Idempotency-Key') || '';
    const seen = await env.DB.prepare('SELECT 1 FROM reservations WHERE booking_key_hash = ?').bind(`${await digest(key)}`).first();
    if (!seen) await adminRateLimit(env.DB, request, 'booking');
    const result = await createBooking(env.DB,body,key,new Date(),config);
    if (!seen) {
      const b = parseBooking(body,config);
      const id = String(result.reservation.id);
      const guest = {id,reference:String(result.reservation.shortCode),name:b.customer.name,email:b.customer.email,date:b.date,time:b.time,guests:b.guestCount};
      await sendReservationMail(env,'request',{...guest,cancelUrl:getSiteUrl(`/reservierungen/${id}/stornieren?token=${result.cancellationToken}`).toString()});
      await sendReservationMail(env,'owner',{...guest,phone:b.customer.phone});
      await sendTelegramAlert(env,{id,reference:guest.reference,date:b.date,time:b.time,guests:b.guestCount});
    }
    return result;
  });
}
