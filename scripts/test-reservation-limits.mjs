// The reservation form's first render uses the saved limits (no hard-coded 6 or 4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultOperations } from "../lib/operations-config.ts";
import { reservationLimits } from "../lib/reservation-limits.ts";

test("limits follow the saved settings", () => {
  const config = structuredClone(defaultOperations);
  config.restaurant.reservation.maximumGuests = 24;
  config.restaurant.reservation.guestSelectLimit = 24;
  const limits = reservationLimits(config);
  assert.equal(limits.maxGuests, 24);
  assert.equal(limits.guestLimit, 24);
  assert.equal(limits.horizonDays, config.booking.horizonDays);
  assert.ok(limits.groupNote.de.includes("24"), "German note shows the new number");
  assert.ok(limits.groupNote.en.includes("24"), "English note shows the new number");
});

test("online maximum is the smaller of the two limits", () => {
  const config = structuredClone(defaultOperations);
  config.restaurant.reservation.maximumGuests = 10;
  config.restaurant.reservation.guestSelectLimit = 6;
  assert.equal(reservationLimits(config).maxGuests, 6);
});
