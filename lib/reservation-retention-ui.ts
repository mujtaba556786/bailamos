// Wording for the admin's 3-month storage reminder (components/admin-retention-reminder.tsx).
export type RetentionStatus = { cutoff: string; due: number; anonymised: number; dryRun: boolean };

function germanDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}

/** Text for the reminder, or null when nothing is due (the reminder is then hidden). */
export function retentionReminderText(status: RetentionStatus) {
  if (status.due <= 0) return null;
  const count = status.due === 1 ? "1 Reservierung ist" : `${status.due} Reservierungen sind`;
  const before = germanDate(status.cutoff);
  return {
    title: `${count} älter als 3 Monate`,
    detail: `Laut Datenschutzerklärung müssen Name, Telefon, E-Mail und Notizen von Reservierungen vor dem ${before} gelöscht werden.`,
    confirm: `Bei ${status.due === 1 ? "1 Reservierung" : `${status.due} Reservierungen`} vor dem ${before} werden Name, Telefonnummer, E-Mail-Adresse, Wünsche und Notizen gelöscht.`,
  };
}
