// Online bookings never start before 12:30, even though the restaurant opens at 12:00.
// Shared by the booking policy (server) and the admin preview (browser). No imports, so it stays client-safe.
export const FIRST_ONLINE_BOOKING_MINUTE = 12 * 60 + 30; // TODO: make this an admin setting
// Guests can book up to 21:00, even if the full table time would end after closing. The table time itself stays the same.
// Only on days that are open until 22:00 or later, so there is always at least one hour before closing.
export const LAST_ONLINE_BOOKING_MINUTE = 21 * 60; // TODO: make this an admin setting
