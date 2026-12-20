// Time helpers. Open-Meteo is asked for Europe/Paris local times ("2026-12-20T09:00"),
// so most work is done on local date strings.

const TZ = 'Europe/Paris';

/** Local date "YYYY-MM-DD" in Paris for a Date. */
export function parisDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Local "YYYY-MM-DDTHH:00" in Paris for a Date. */
export function parisHour(d = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:00`;
}

/** Add days to a "YYYY-MM-DD" string. */
export function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday for a "YYYY-MM-DD" string. */
export function weekday(dateStr) {
  return new Date(`${dateStr}T12:00:00Z`).getUTCDay();
}

/** "YYYY-MM-DDTHH:MM" local string → hour of day (number). */
export const hourOf = (t) => Number(t.slice(11, 13));
export const dateOf = (t) => t.slice(0, 10);

/** Hours between two ISO timestamps (b − a). */
export function hoursBetween(a, b = new Date().toISOString()) {
  if (!a) return Infinity;
  return (new Date(b) - new Date(a)) / 3_600_000;
}

/** Unix seconds → ISO string. */
export const unixToIso = (s) => (s ? new Date(s * 1000).toISOString() : null);
