// Re-ranking in the browser with the same code the data job uses
// (pipeline/scoring/score.mjs), so favourites and filters give the same answers.

import { recommendDay, bestDay } from '../../../pipeline/scoring/score.mjs';

const cache = new WeakMap();
function scored(data) {
  if (!cache.has(data)) cache.set(data, data.resorts.map((r) => ({ id: r.id, name: r.name, days: r.scores })));
  return cache.get(data);
}

const parts = (d) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );

/** Today's date in Paris, "YYYY-MM-DD". */
export function parisToday(now = new Date()) {
  const p = parts(now);
  return `${p.year}-${p.month}-${p.day}`;
}
export function parisHourNow(now = new Date()) {
  return Number(parts(now).hour);
}

/**
 * First date index worth showing: today, or tomorrow once today's skiing is over
 * (after 16:00). Also correct when the data is from yesterday.
 */
export function firstUsable(data, now = new Date()) {
  const t = parisToday(now);
  let i = data.dates.findIndex((d) => d >= t);
  if (i < 0) return data.dates.length; // all dates are in the past
  if (data.dates[i] === t && parisHourNow(now) >= 16) i += 1;
  return i;
}

export function recommend(data, i, ids = null) {
  return recommendDay(scored(data), i, data.scoringConfig, ids);
}

export function bestDayFor(data, i, ids = null, now = new Date()) {
  return bestDay(scored(data), i, data.dates, data.scoringConfig, ids, firstUsable(data, now));
}

/** Weekend dates (Saturday and Sunday) still ahead, within the forecast. */
export function weekendIndexes(data, now = new Date()) {
  const start = firstUsable(data, now);
  const sat = data.days.findIndex((d, k) => k >= start && d.weekday === 6);
  const sun = data.days.findIndex((d, k) => k >= start && d.weekday === 0 && (sat < 0 || k === sat + 1));
  return [sat, sun].filter((k) => k >= 0);
}

// ── Filters ──

export const SIZE_LABELS = { any: 'Any size', small: 'Small', medium: 'Medium', large: 'Large' };
export const ALT_LABELS = { 0: 'Any', 2000: '2000 m+', 2500: '2500 m+', 3000: '3000 m+' };

export function sizeOf(r) {
  const lifts = r.lifts ?? r.report?.liftsTotal ?? 0;
  if (lifts >= 40 || (r.areaKm ?? 0) >= 150) return 'large';
  if (lifts >= 15) return 'medium';
  return 'small';
}

export const DEFAULT_FILTERS = { favouritesOnly: false, size: 'any', minSummit: 0, massif: 'any' };

export function activeFilterCount(f) {
  return (f.favouritesOnly ? 1 : 0) + (f.size !== 'any' ? 1 : 0) + (f.minSummit ? 1 : 0) + (f.massif !== 'any' ? 1 : 0);
}

/** Resort ids that pass the filters, or null when no filter is on. */
export function filteredIds(data, f, favourites) {
  if (!activeFilterCount(f)) return null;
  return data.resorts
    .filter((r) => (!f.favouritesOnly || favourites.includes(r.id)) && (f.size === 'any' || sizeOf(r) === f.size) && r.summitAlt >= f.minSummit && (f.massif === 'any' || String(r.massif?.id) === String(f.massif)))
    .map((r) => r.id);
}

// ── Saved on this device ──

export function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...(Array.isArray(fallback) ? {} : fallback), ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
}
export function loadList(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode or full: keep in memory only */
  }
}
