// Formatting helpers: dates, ages and how stale a piece of data is.

const TZ = 'Europe/Paris';

export function hoursSince(iso, now = Date.now()) {
  if (!iso) return null;
  return (now - new Date(iso).getTime()) / 3_600_000;
}

/** "12 min ago", "3 h ago", "yesterday 16:00", "2 days ago". */
export function ago(iso, now = Date.now()) {
  const h = hoursSince(iso, now);
  if (h == null) return 'unknown';
  if (h < 1 / 60) return 'just now';
  if (h < 1) return `${Math.round(h * 60)} min ago`;
  if (h < 20) return `${Math.round(h)} h ago`;
  if (h < 48) return `yesterday ${clock(iso)}`;
  return `${Math.round(h / 24)} days ago`;
}

export function clock(iso) {
  return new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
}

/** "amber" or "red" when older than the limits in scoring.yaml (stale_hours). */
export function staleness(iso, limits, now = Date.now()) {
  const h = hoursSince(iso, now);
  if (h == null || !limits) return 'unknown';
  if (h >= limits.red) return 'red';
  if (h >= limits.amber) return 'amber';
  return 'ok';
}

export function dayLong(date) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
export function dayShort(date) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
}

/** "Tomorrow", "Today" or the weekday. */
export function relativeDay(date, today) {
  if (date === today) return 'Today';
  const t = new Date(`${today}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  if (date === t.toISOString().slice(0, 10)) return 'Tomorrow';
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long' });
}

export function drive(minutes) {
  if (minutes == null) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

export const cm = (x) => (x == null ? '–' : `${Math.round(x)}`);

/** ["21 cm fresh overnight", "light wind"] -> "21 cm fresh overnight, light wind." */
export function sentence(parts) {
  if (!parts?.length) return '';
  const s = parts.join(', ');
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}

export const FACTORS = [
  { key: 'fresh_snow', name: 'Fresh snow' },
  { key: 'snow_depth', name: 'Snow depth' },
  { key: 'snow_quality', name: 'Snow quality' },
  { key: 'wind', name: 'Wind' },
  { key: 'visibility', name: 'Visibility' },
  { key: 'open_terrain', name: 'Open terrain' },
  { key: 'avalanche', name: 'Avalanche risk' },
];

export const RISK_NAMES = { 1: 'low', 2: 'moderate', 3: 'considerable', 4: 'high', 5: 'very high' };
