// Builds one record per resort from all sources, with a source and a time on
// every value, and cross-checks between sources.

import { dailySummaries, recentSnow, ensembleSpread } from './weather.mjs';
import { depthAtAltitude, riskForAltitude } from '../sources/bra.mjs';
import { dayContext } from '../sources/holidays.mjs';
import { hoursBetween, weekday } from '../lib/time.mjs';

// A feed sometimes reports 0 lifts in total, or zero snow everywhere: treat as "not reported".
function clean(r) {
  if (!r) return null;
  const c = { ...r };
  if (!c.liftsTotal) { c.liftsOpen = null; c.liftsTotal = null; }
  if (!c.pistesTotal) { c.pistesOpen = null; c.pistesTotal = null; }
  if (!c.snowTopCm && !c.snowBottomCm) { c.snowTopCm = null; c.snowBottomCm = null; }
  // 0 cm at the top with snow at the bottom is a reporting error.
  if (c.snowTopCm === 0 && c.snowBottomCm > 0) c.snowTopCm = null;
  return c;
}

/** Pick the freshest resort feed that has numbers, and compare the two feeds. */
function resortReport(resort, skiradar, openpiste) {
  const sr = clean(skiradar?.byId?.[resort.feeds?.skiradar]?.report || null);
  const op = clean(openpiste?.bySlug?.[resort.feeds?.openpiste] || null);
  const cands = [];
  if (sr?.reportedAt) cands.push({ source: 'skiradar', ...sr });
  if (op?.reportedAt) cands.push({ source: 'openpiste', ...op });
  // SkiRadar first: it drops operators' night-time zeros. open-piste only when
  // SkiRadar has nothing, or is more than 36 h older.
  const rank = (c) => new Date(c.reportedAt).getTime() + (c.source === 'skiradar' ? 36 * 3_600_000 : 0);
  cands.sort((a, b) => rank(b) - rank(a));
  // Freshest report that actually has the numbers (a feed can be recent but empty).
  const best = cands.find((c) => c.liftsOpen != null) || null;
  const bestSnow = cands.find((c) => c.snowTopCm != null || c.snowBottomCm != null) || null;
  let liftsAgree = null;
  // Only compare reports from the same half-day; otherwise the older one is just out of date.
  const sameTime = sr?.reportedAt && op?.reportedAt && Math.abs(new Date(sr.reportedAt) - new Date(op.reportedAt)) <= 12 * 3_600_000;
  if (sameTime && sr?.liftsOpen != null && op?.liftsOpen != null) {
    const tol = Math.max(2, 0.1 * Math.max(sr.liftsTotal || 0, op.liftsTotal || 0));
    liftsAgree = Math.abs(sr.liftsOpen - op.liftsOpen) <= tol;
  }
  return {
    liftsOpen: best?.liftsOpen ?? null,
    liftsTotal: best?.liftsTotal ?? resort.lifts ?? null,
    pistesOpen: best?.pistesOpen ?? null,
    pistesTotal: best?.pistesTotal ?? null,
    snowTopCm: bestSnow?.snowTopCm ?? null,
    snowBottomCm: bestSnow?.snowBottomCm ?? null,
    snowReportedAt: bestSnow?.reportedAt ?? null,
    snowSource: bestSnow?.source ?? null,
    lastSnowfall: sr?.lastSnowfall ?? null,
    status: sr?.status ?? (op ? (op.isOpen ? 'ouvert' : 'ferme') : null),
    seasonOpen: op?.seasonOpen ?? null,
    seasonClose: op?.seasonClose ?? null,
    reportedAt: best?.reportedAt ?? null,
    source: best?.source ?? null,
    crossCheck: {
      skiradar: sr ? { liftsOpen: sr.liftsOpen, liftsTotal: sr.liftsTotal, snowTopCm: sr.snowTopCm, snowBottomCm: sr.snowBottomCm, reportedAt: sr.reportedAt } : null,
      openpiste: op ? { liftsOpen: op.liftsOpen, liftsTotal: op.liftsTotal, snowTopCm: op.snowTopCm, snowBottomCm: op.snowBottomCm, reportedAt: op.reportedAt } : null,
      liftsAgree,
    },
  };
}

/** Snow depth: resort's own figure if recent, otherwise the bulletin's, otherwise the model's. */
function snowDepth(resort, report, bulletin, summitDay0, staleHours) {
  const fresh = report.snowReportedAt && hoursBetween(report.snowReportedAt) <= staleHours;
  const braTop = bulletin ? depthAtAltitude(bulletin.snowDepth.levels, resort.summit.alt) : null;
  const braBottom = bulletin ? depthAtAltitude(bulletin.snowDepth.levels, resort.base.alt) : null;
  const pick = (resortCm, bra, modelCm) => {
    if (fresh && resortCm != null) return { cm: resortCm, source: 'resort', at: report.snowReportedAt, feed: report.snowSource };
    if (bra?.cm != null) return { cm: bra.cm, source: 'avalanche-bulletin', at: bulletin.writtenAt, atAltitude: bra.atAltitude };
    if (modelCm != null) return { cm: modelCm, source: 'model', at: null };
    return { cm: null, source: null, at: null };
  };
  const top = pick(report.snowTopCm, braTop, summitDay0?.modelSnowDepthCm ?? null);
  const bottom = pick(report.snowBottomCm, braBottom, null);
  // Flag big differences between the resort's figure and the bulletin's at the same altitude.
  let disagreement = null;
  if (report.snowTopCm != null && braTop?.cm && !braTop.extrapolated) {
    const ratio = report.snowTopCm / braTop.cm;
    if (ratio > 1.6 || ratio < 0.6) disagreement = `resort reports ${report.snowTopCm} cm at the top, bulletin ${braTop.cm} cm at ${braTop.atAltitude} m`;
  }
  return { top, bottom, bulletin: { top: braTop, bottom: braBottom }, modelTopCm: summitDay0?.modelSnowDepthCm ?? null, disagreement };
}

/** Avalanche level for each date for this resort, from the massif's bulletins. */
function avalancheFor(resort, massif, date) {
  if (!massif) return null;
  const day = massif.byDate?.[date];
  if (day?.max != null) {
    return { level: riskForAltitude(day, resort.summit.alt), max: day.max, low: day.low, high: day.high, splitAltitude: day.splitAltitude, source: day.kind, writtenAt: day.writtenAt };
  }
  return null;
}

/**
 * @param {object} p
 * @param {object[]} p.resorts            resort definitions
 * @param {string[]} p.dates              today … today+6
 * @param {string}   p.nowLabel           "YYYY-MM-DDTHH:00" Paris
 * @param {Record<string,{summit:object, base:object}>} p.blends
 * @param {Record<string,object>} p.ensembles   resort id → ensembleDaily
 * @param {Record<number,object>} p.massifs     massif id → bulletin + byDate
 */
export function buildResorts({ resorts, dates, nowLabel, blends, ensembles, massifs, skiradar, openpiste, holidays, scoring }) {
  const staleResortSnow = scoring?.stale_hours?.resort_snow?.red ?? 72;
  const days = dates.map((date) => ({ date, weekday: weekday(date), ...dayContext(date, holidays) }));
  const out = resorts.map((r) => {
    const b = blends[r.id];
    const summitDaily = b?.summit ? dailySummaries(b.summit, dates) : null;
    const baseDaily = b?.base ? dailySummaries(b.base, dates) : null;
    const massif = r.massif?.id != null ? massifs?.[r.massif.id] : null;
    const report = resortReport(r, skiradar, openpiste);
    const depth = snowDepth(r, report, massif, summitDaily?.[0], staleResortSnow);
    const recent = {
      summit: b?.summit ? recentSnow(b.summit, nowLabel) : null,
      base: b?.base ? recentSnow(b.base, nowLabel) : null,
      bulletin: massif ? { altitude: massif.freshSnow?.altitude, days: massif.freshSnow?.days, writtenAt: massif.writtenAt } : null,
    };
    return {
      id: r.id,
      name: r.name,
      area: r.area ?? null,
      massif: r.massif ?? null,
      drive: r.drive ?? null,
      summitAlt: r.summit.alt,
      baseAlt: r.base.alt,
      lifts: r.lifts ?? null,
      pisteKm: r.piste_km ?? null,
      areaKm: r.area_km ?? null,
      links: r.links ?? {},
      includes: r.includes ?? [],
      feedNote: r.feed_note ?? null,
      location: { lat: r.village?.lat ?? r.base.lat, lon: r.village?.lon ?? r.base.lon },
      report,
      snowDepth: depth,
      recent,
      days: dates.map((date, i) => ({
        date,
        summit: summitDaily?.[i] ?? null,
        base: baseDaily?.[i]
          ? { snowCm: baseDaily[i].snowCm, rainMm: baseDaily[i].rainMm, tempMin: baseDaily[i].tempMin, tempMax: baseDaily[i].tempMax }
          : null,
        avalanche:
          avalancheFor(r, massif, date) ??
          // Today's bulletin was written yesterday; until we have it, use the level the resort posts.
          (i === 0 && openpiste?.bySlug?.[r.feeds?.openpiste]?.avalancheRisk != null
            ? { level: openpiste.bySlug[r.feeds.openpiste].avalancheRisk, max: openpiste.bySlug[r.feeds.openpiste].avalancheRisk, source: 'resort', writtenAt: openpiste.bySlug[r.feeds.openpiste].reportedAt }
            : null),
        ensemble: summitDaily?.[i] ? ensembleSpread(ensembles?.[r.id], summitDaily[i]) : null,
        bulletinWind: massif?.windByDate?.[date] ?? null,
      })),
    };
  });
  return { days, resorts: out };
}

/**
 * Keep avalanche levels by validity date across runs: today's level comes from
 * yesterday's bulletin, so earlier bulletins' days are kept.
 */
export function massifsByDate(bulletins, previousMassifs, today) {
  const out = {};
  for (const b of bulletins || []) {
    const prev = previousMassifs?.[b.id]?.byDate || {};
    const byDate = {};
    for (const [d, v] of Object.entries(prev)) if (d >= today) byDate[d] = v;
    if (b.risk?.date) byDate[b.risk.date] = { ...b.risk, kind: 'bulletin', writtenAt: b.writtenAt };
    if (b.riskJ2?.date && b.riskJ2.max != null && (!byDate[b.riskJ2.date] || byDate[b.riskJ2.date].kind !== 'bulletin')) {
      byDate[b.riskJ2.date] = { max: b.riskJ2.max, low: null, high: null, splitAltitude: null, kind: 'bulletin-j2', writtenAt: b.writtenAt };
    }
    const windByDate = windFromSteps(b, previousMassifs?.[b.id]?.windByDate, today);
    out[b.id] = { ...b, byDate, windByDate };
  }
  // Massifs whose bulletin failed this run: keep the old one, marked stale.
  for (const [id, m] of Object.entries(previousMassifs || {})) {
    if (!out[id]) out[id] = { ...m, stale: true, byDate: Object.fromEntries(Object.entries(m.byDate || {}).filter(([d]) => d >= today)), windByDate: windFromSteps(m, m.windByDate, today) };
  }
  return out;
}

/** Forecasters' wind at their two reference altitudes, by date (06:00 and 12:00 steps). */
function windFromSteps(b, previous, today) {
  const windByDate = {};
  for (const [d, v] of Object.entries(previous || {})) if (d >= today) windByDate[d] = v;
  for (const st of b.weather?.steps || []) {
    const d = String(st.time).slice(0, 10);
    const h = Number(String(st.time).slice(11, 13));
    if ((h !== 6 && h !== 12) || d < today) continue;
    const prev = windByDate[d]?.writtenAt === b.writtenAt ? windByDate[d] : null;
    windByDate[d] = {
      altitudes: b.weather.windAltitudes,
      kmh: st.windKmh.map((x, k) => Math.max(x ?? 0, prev?.kmh?.[k] ?? 0)),
      writtenAt: b.writtenAt,
    };
  }
  return windByDate;
}
