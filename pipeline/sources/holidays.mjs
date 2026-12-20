// French school holidays (zones A, B, C) and public holidays, from official open data
// (Ministère de l'Éducation nationale, Licence Ouverte 2.0; calendrier.api.gouv.fr).

import { getJson } from '../lib/http.mjs';
import { addDays, parisDate } from '../lib/time.mjs';

function schoolYears(today) {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const start = m >= 8 ? y : y - 1;
  return [`${start}-${start + 1}`, `${start + 1}-${start + 2}`];
}

/** Returns { school: [{zone, name, firstDay, lastDay}], public: {date: name} }. */
export async function fetchHolidays({ schoolUrl, publicUrl }) {
  const today = parisDate();
  const years = schoolYears(today);
  const where = `zones in ("Zone A","Zone B","Zone C") and annee_scolaire in (${years.map((y) => `"${y}"`).join(',')})`;
  // The API returns at most 100 records per call (one per académie), so page through.
  const records = [];
  for (let offset = 0; offset < 2000; offset += 100) {
    const params = new URLSearchParams({ where, limit: '100', offset: String(offset) });
    const j = await getJson(`${schoolUrl}?${params}`);
    records.push(...(j.results || []));
    if (!j.results?.length || records.length >= (j.total_count ?? 0)) break;
  }
  const seen = new Set();
  const school = [];
  for (const r of records) {
    // start_date is midnight Paris time of the first day off, written in UTC;
    // end_date is midnight of the day classes resume.
    const firstDay = parisDate(new Date(r.start_date));
    const resume = parisDate(new Date(r.end_date));
    const lastDay = resume > firstDay ? addDays(resume, -1) : firstDay;
    const key = `${r.zones}|${r.description}|${firstDay}`;
    if (seen.has(key)) continue;
    seen.add(key);
    school.push({ zone: r.zones.replace('Zone ', ''), name: r.description, firstDay, lastDay });
  }
  school.sort((a, b) => a.firstDay.localeCompare(b.firstDay) || a.zone.localeCompare(b.zone));
  if (!school.length) throw new Error('No school holidays returned');
  for (const z of ['A', 'B', 'C']) if (!school.some((h) => h.zone === z)) throw new Error(`No holidays found for zone ${z}`);
  const pub = await getJson(publicUrl);
  return { school, public: pub };
}

/** Which zones are on holiday on a date, and whether it is a public holiday. */
export function dayContext(date, holidays) {
  const zones = [...new Set((holidays?.school || []).filter((h) => date >= h.firstDay && date <= h.lastDay).map((h) => h.zone))].sort();
  const publicHoliday = holidays?.public?.[date] || null;
  return { zones, publicHoliday };
}
