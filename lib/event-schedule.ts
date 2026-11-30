// Which events may appear on public pages. Pure function so it can be tested without React or the database.
// An event is shown only when it is published and its date is today (Berlin) or later. Past events stay in the
// admin system but never reach guests, even if nobody unpublished them.
export function upcomingPublishedEvents<T extends { published: boolean; date: string }>(events: T[], today: string): T[] {
  return events
    .filter((event) => event.published && event.date !== "" && event.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
}
