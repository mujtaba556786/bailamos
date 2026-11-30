// Values the reservation form needs on its first render, taken from the saved settings.
// Uses the same functions as /api/reservations, so the server-rendered page and the API agree.
import type { OperationsConfig } from "./operations-config.ts";
import { onlineMaxGuests } from "./booking-policy.ts";
import { groupNoteText } from "./booking-rules.ts";
import { displayPhone } from "./guest-info.ts";

export type ReservationLimits = {
  maxGuests: number;
  guestLimit: number;
  horizonDays: number;
  groupNote: { de: string; en: string };
};

export function reservationLimits(config: OperationsConfig): ReservationLimits {
  const reservation = config.restaurant.reservation;
  const phone = displayPhone(config.restaurant.contact.phone);
  return {
    maxGuests: onlineMaxGuests(config),
    guestLimit: reservation.guestSelectLimit,
    horizonDays: config.booking.horizonDays,
    groupNote: {
      de: groupNoteText(reservation.largeGroupNote.de, reservation.guestSelectLimit, phone),
      en: groupNoteText(reservation.largeGroupNote.en, reservation.guestSelectLimit, phone),
    },
  };
}
