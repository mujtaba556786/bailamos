// Online bookings never start before 12:30, even though the restaurant opens at 12:00.
// Shared by the booking policy (server) and the admin preview (browser). No imports, so it stays client-safe.
export const FIRST_ONLINE_BOOKING_MINUTE = 12 * 60 + 30; // TODO: make this an admin setting
