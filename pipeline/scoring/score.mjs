// Powder score, day views and best-day suggestion.
// Pure functions with no Node-only imports: the app reuses this file in the browser
// (e.g. to re-rank using only your favourites). Settings come from config/scoring.yaml.

import { curve, clamp, round } from '../lib/curve.mjs';

const CONF = ['high', 'medium', 'low'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dayName = (date) => DAY_NAMES[new Date(`${date}T12:00:00Z`).getUTCDay()];

// ─────────────────────────── components ───────────────────────────

/** Fresh snow (cm) weighted by when it fell relative to the ski day. */
export function weightedFreshSnow(windows, tw) {
  if (!windows) return null;
  const parts = {
    overnight: (windows.overnight ?? 0) * tw.overnight,
    dayBefore: (windows.dayBefore ?? 0) * tw.day_before,
    twoDaysBefore: (windows.twoDaysBefore ?? 0) * tw.two_days_before,
    threeDaysBefore: (windows.threeDaysBefore ?? 0) * tw.three_days_before,
    duringTheDay: (windows.duringTheDay ?? 0) * tw.during_the_day,
  };
  return { cm: round(Object.values(parts).reduce((a, b) => a + b, 0)), parts };
}

/** Forecasters' wind (mean, km/h) at an altitude, from their two reference altitudes. */
function bulletinWindAt(bw, alt) {
  if (!bw?.kmh?.length || !bw.altitudes?.length) return null;
  const [a1, a2] = bw.altitudes;
  const [w1, w2] = bw.kmh;
  if (a2 == null || w2 == null) return w1;
  if (alt <= a1) return w1;
  if (alt >= a2) return w2;
  return w1 + ((w2 - w1) * (alt - a1)) / (a2 - a1);
}

/** Strongest of three gust estimates at the summit, with where it came from. */
export function summitGust(day, summitAlt, cfg) {
  const c = [];
  if (day.summit?.gustMaxKmh != null) c.push({ kmh: day.summit.gustMaxKmh, source: 'model gust' });
  if (day.summit?.freeWindMaxKmh != null) c.push({ kmh: day.summit.freeWindMaxKmh * cfg.wind.free_air_gust_factor, source: 'free-air wind' });
  const b = bulletinWindAt(day.bulletinWind, summitAlt);
  if (b != null) c.push({ kmh: b * cfg.wind.bulletin_gust_factor, source: 'avalanche forecasters' });
  if (!c.length) return null;
  const best = c.reduce((a, x) => (x.kmh > a.kmh ? x : a));
  return { kmh: Math.round(best.kmh), source: best.source, all: c.map((x) => ({ ...x, kmh: Math.round(x.kmh) })) };
}

/** Avalanche level for day i: bulletin when there is one, otherwise an estimate. */
export function avalancheLevel(resort, i, cfg) {
  const a = resort.days[i]?.avalanche;
  if (a?.level != null) return { level: a.level, source: a.source, estimated: false, split: a.splitAltitude ? { low: a.low, high: a.high, at: a.splitAltitude } : null };
  // Nearest known level before this day, otherwise after it.
  let base = null;
  for (let k = i - 1; k >= 0 && base == null; k--) base = resort.days[k]?.avalanche?.level ?? null;
  for (let k = i + 1; k < resort.days.length && base == null; k++) base = resort.days[k]?.avalanche?.level ?? null;
  if (base == null) return null;
  const w = resort.days[i]?.summit?.windows;
  const newSnow = w ? (w.overnight ?? 0) + (w.dayBefore ?? 0) + (w.twoDaysBefore ?? 0) : 0;
  let level = base;
  for (const [cm, add] of cfg.avalanche.estimate_add_level) if (newSnow >= cm) level = base + add;
  const dry = w ? newSnow + (w.threeDaysBefore ?? 0) < cfg.avalanche.estimate_drop_when_dry_cm : false;
  if (dry && base >= 3 && level === base) level = base - 1;
  return { level: clamp(level, 1, 5), source: 'estimated', estimated: true, split: null };
}

/** Is the resort closed on this date? Only when it clearly says so. */
export function isClosed(resort, date, nowIso) {
  const r = resort.report || {};
  if (r.seasonOpen && date < r.seasonOpen) return 'season not started';
  if (r.seasonClose && date > r.seasonClose) return 'season over';
  const fresh = r.reportedAt && (new Date(nowIso) - new Date(r.reportedAt)) / 3_600_000 <= 36;
  if (fresh && r.liftsOpen === 0 && r.liftsTotal > 0) return 'no lifts open in the latest report';
  return null;
}

/** Points taken off for crowds on a date. */
export function crowdPenalty(day, cfg) {
  const c = cfg.crowds;
  let p = 0;
  const reasons = [];
  if (day.weekday === 0 || day.weekday === 6) { p += c.weekend_day; reasons.push('weekend'); }
  if (day.zones?.length) { p += c.per_zone_on_holiday * day.zones.length; reasons.push(day.zones.length === 3 ? 'school holidays in all zones' : `school holidays in zone${day.zones.length > 1 ? 's' : ''} ${day.zones.join(' and ')}`); }
  if (day.publicHoliday) { p += c.public_holiday; reasons.push(day.publicHoliday); }
  return { points: Math.min(p, c.max_penalty), reasons };
}

/** Forecast confidence for day i at this resort. */
export function confidence(resort, i, cfg) {
  const c = cfg.confidence;
  let level = CONF.indexOf(c.by_lead_day[i] ?? 'low');
  const why = [];
  // Today's snow has mostly fallen already: model differences there are not forecast doubt.
  if (i === 0) return { level: CONF[level], reasons: why };
  const relevant = [resort.days[i - 1], resort.days[i]].filter(Boolean);
  const spread = Math.max(0, ...relevant.map((d) => (d.ensemble?.snowP90 != null ? d.ensemble.snowP90 - d.ensemble.snowP10 : 0)));
  if (spread > c.ensemble_spread_cm) { level++; why.push(`forecast members differ by ${Math.round(spread)} cm`); }
  const disagree = Math.max(0, ...relevant.map((d) => {
    const v = Object.values(d.summit?.snowByModel || {}).filter((x) => x != null);
    return v.length > 1 ? Math.max(...v) - Math.min(...v) : 0;
  }));
  if (disagree > c.model_disagreement_cm) { level++; why.push(`models differ by ${Math.round(disagree)} cm`); }
  return { level: CONF[Math.min(level, 2)], reasons: why };
}

// ─────────────────────────── score ───────────────────────────

/**
 * Score one resort on day i. Returns the score (0–100), the day score (minus
 * crowds), each component's input, sub-score and points, warnings and confidence.
 */
export function scoreResortDay(resort, i, ctx) {
  const { cfg, days, nowIso } = ctx;
  const day = resort.days[i];
  const date = day.date;
  const s = day.summit;
  const closed = isClosed(resort, date, nowIso);
  const crowd = crowdPenalty(days[i], cfg);
  const conf = confidence(resort, i, cfg);
  if (!s) return { date, score: null, dayScore: null, closed: closed || 'no forecast', components: {}, warnings: [], confidence: conf, crowd };

  const comp = {};
  // Fresh snow
  const fresh = weightedFreshSnow(s.windows, cfg.fresh_snow.timing_weights);
  comp.fresh_snow = {
    score: curve(cfg.fresh_snow.curve, fresh.cm),
    value: fresh.cm,
    label: `${Math.round(fresh.cm)} cm counted: ${Math.round(s.windows.overnight)} cm overnight, ${Math.round(s.windows.dayBefore)} cm the day before, ${Math.round(s.windows.twoDaysBefore + s.windows.threeDaysBefore)} cm earlier, ${Math.round(s.windows.duringTheDay)} cm during the morning`,
  };
  // Wind
  const gust = summitGust(day, resort.summitAlt, cfg);
  comp.wind = gust
    ? { score: curve(cfg.wind.curve, gust.kmh), value: gust.kmh, label: `gusts about ${gust.kmh} km/h at the summit (${gust.source})` }
    : { score: null, value: null, label: 'no wind forecast' };
  // Visibility
  const v = cfg.visibility;
  const sun = curve(v.sunshine_curve, s.sunHours ?? 0);
  const cloud = s.cloudPct != null ? curve(v.cloud_curve, s.cloudPct) : sun;
  const snowing = Math.min(v.snowing_penalty_max, (s.windows.skiHours ?? 0) * v.snowing_penalty_per_cm);
  comp.visibility = {
    score: clamp(v.sunshine_share * sun + (1 - v.sunshine_share) * cloud - snowing),
    value: s.sunHours,
    label: `${s.sunHours ?? '?'} h of sun, ${s.cloudPct ?? '?'}% low/mid cloud${s.windows.skiHours >= 1 ? `, ${Math.round(s.windows.skiHours)} cm falling during ski hours` : ''}`,
  };
  // Avalanche
  const av = avalancheLevel(resort, i, cfg);
  comp.avalanche = av
    ? { score: cfg.avalanche.level_score[av.level], value: av.level, label: `level ${av.level}${av.split ? ` (${av.split.low} below / ${av.split.high} above ${av.split.at} m)` : ''}${av.estimated ? ', estimated' : av.source === 'bulletin-j2' ? ', bulletin outlook' : av.source === 'resort' ? ', posted by the resort' : ''}` }
    : { score: null, value: null, label: 'no bulletin' };
  // Snow depth (future days: plus part of the snow forecast until then)
  const d = cfg.snow_depth;
  const added = i === 0 ? 0 : resort.days.slice(1, i + 1).reduce((t, x) => t + (x.summit?.windows?.overnight ?? 0) + (x.summit?.windows?.dayBefore ?? 0), 0) * d.future_new_snow_factor;
  const top = resort.snowDepth?.top?.cm != null ? resort.snowDepth.top.cm + added : null;
  const bottom = resort.snowDepth?.bottom?.cm != null ? resort.snowDepth.bottom.cm + added * 0.5 : null;
  comp.snow_depth = top != null
    ? {
        score: d.top_share * curve(d.top_curve, top) + (1 - d.top_share) * curve(d.bottom_curve, bottom ?? top * 0.3),
        value: Math.round(top),
        label: added >= 1
          ? `about ${Math.round(top)} cm at the top and ${bottom != null ? Math.round(bottom) : '?'} cm at the bottom by then (${Math.round(resort.snowDepth.top.cm)} cm now, plus settled new snow)`
          : `${Math.round(top)} cm at the top, ${bottom != null ? Math.round(bottom) : '?'} cm at the bottom`,
      }
    : { score: null, value: null, label: 'no snow depth' };
  // Open terrain
  const o = cfg.open_terrain;
  const rep = resort.report || {};
  let pct = rep.liftsTotal && rep.liftsOpen != null ? (100 * rep.liftsOpen) / rep.liftsTotal : rep.pistesTotal && rep.pistesOpen != null ? (100 * rep.pistesOpen) / rep.pistesTotal : null;
  let terrainScore = pct != null ? curve(o.curve, pct) : o.unknown_score;
  let terrainLabel = pct != null ? `${rep.liftsOpen ?? rep.pistesOpen}/${rep.liftsTotal ?? rep.pistesTotal} ${rep.liftsTotal ? 'lifts' : 'pistes'} open in the latest report` : 'lift status not published: typical day assumed';
  if (i > 0 && gust && gust.kmh >= o.wind_closure_gust_kmh) {
    terrainScore *= o.wind_closure_factor;
    terrainLabel += `; top lifts may close in the wind`;
  }
  comp.open_terrain = { score: terrainScore, value: pct != null ? Math.round(pct) : null, label: terrainLabel };
  // Snow quality
  const q = cfg.snow_quality;
  const mid = (resort.summitAlt + resort.baseAlt) / 2;
  const rain = s.windows.rainLast48h ?? 0;
  let quality = q.ok_score;
  let qLabel = 'cold, dry snow';
  if (rain >= 1) { quality = q.rain_on_snow_score; qLabel = `${round(rain)} mm of rain at the summit in the last 2 days`; }
  else if (s.freezingLevelM != null && s.freezingLevelM > mid) { quality = q.warm_freezing_level_score; qLabel = `freezing level ${s.freezingLevelM} m, above mid-mountain (${Math.round(mid)} m): heavy snow`; }
  comp.snow_quality = { score: quality, value: rain, label: qLabel };

  // Combine: weights scaled to 100; a component without data is left out and the rest rescaled.
  const w = cfg.weights;
  const used = Object.keys(w).filter((k) => comp[k]?.score != null);
  const total = used.reduce((t, k) => t + w[k], 0);
  let score = 0;
  for (const k of Object.keys(w)) {
    const c = comp[k];
    c.weight = round((100 * w[k]) / Object.values(w).reduce((a, b) => a + b, 0), 1);
    c.points = c.score != null ? round((100 * w[k] * c.score) / total, 1) : null;
    c.score = c.score != null ? round(c.score, 2) : null;
    if (c.points != null) score += c.points;
  }
  score = Math.round(score);

  const warnings = [];
  if (av && av.level >= cfg.avalanche.warn_from_level) warnings.push({ kind: 'avalanche', text: `Avalanche risk ${av.level}${av.estimated ? ' (estimated)' : ''}: very dangerous off-piste` });
  if (av?.estimated) warnings.push({ kind: 'info', text: 'Avalanche level estimated (beyond the bulletin)' });
  if (pct == null) warnings.push({ kind: 'info', text: 'Lift status not published by the resort' });
  if (conf.level === 'low') warnings.push({ kind: 'info', text: `Low forecast confidence${conf.reasons.length ? `: ${conf.reasons.join(', ')}` : ''}` });
  if (resort.snowDepth?.disagreement) warnings.push({ kind: 'info', text: `Snow depth: ${resort.snowDepth.disagreement}` });

  return {
    date,
    score: closed ? null : score,
    conditions: score, // shown even when closed
    dayScore: closed ? null : score - crowd.points,
    closed,
    components: comp,
    warnings,
    confidence: conf,
    crowd,
    reasons: reasonsFor(comp, s),
  };
}

/** Short reasons for a pick, best first. */
export function reasonsFor(comp, s) {
  const out = [];
  const f = comp.fresh_snow;
  if (f.value >= 5) {
    const on = round(s.windows.overnight);
    out.push({ points: f.points, text: on >= 5 ? `${Math.round(on)} cm fresh overnight` : `${Math.round(s.windows.dayBefore + s.windows.twoDaysBefore)} cm in the last 2 days` });
  }
  if (comp.visibility.score >= 0.7) out.push({ points: comp.visibility.points, text: `sunny (${s.sunHours} h)` });
  else if ((s.windows.skiHours ?? 0) >= 3) out.push({ points: 0, text: 'snowing during the day' });
  if (comp.wind.score != null && comp.wind.score >= 0.8) out.push({ points: comp.wind.points, text: `light wind (~${comp.wind.value} km/h)` });
  if (comp.snow_depth.value >= 150) out.push({ points: comp.snow_depth.points * 0.5, text: `deep snow (${comp.snow_depth.value} cm at the top)` });
  if (comp.open_terrain.value >= 90) out.push({ points: comp.open_terrain.points * 0.5, text: 'nearly everything open' });
  if (comp.avalanche.value != null && comp.avalanche.value <= 2) out.push({ points: comp.avalanche.points * 0.5, text: `avalanche risk ${comp.avalanche.value}` });
  return out.sort((a, b) => (b.points ?? 0) - (a.points ?? 0)).map((r) => r.text);
}

// ─────────────────────────── days ───────────────────────────

/** Ranked resorts for date index i (optionally only some ids). */
export function rankDay(scored, i, ids = null) {
  return scored
    .filter((r) => (!ids || ids.includes(r.id)) && r.days[i]?.score != null)
    .map((r) => ({ id: r.id, name: r.name, score: r.days[i].score, dayScore: r.days[i].dayScore, confidence: r.days[i].confidence.level, reasons: r.days[i].reasons, warnings: r.days[i].warnings }))
    .sort((a, b) => b.score - a.score);
}

/** The recommendation for a day: main pick, alternatives, ranking. */
export function recommendDay(scored, i, cfg, ids = null) {
  const ranking = rankDay(scored, i, ids);
  const n = cfg.recommendation.alternatives;
  return {
    pick: ranking[0] ? { ...ranking[0], reasons: ranking[0].reasons.slice(0, cfg.recommendation.reasons) } : null,
    alternatives: ranking.slice(1, 1 + n).map((r) => ({ ...r, reasons: r.reasons.slice(0, cfg.recommendation.reasons) })),
    ranking: ranking.map(({ id, score, dayScore }) => ({ id, score, dayScore })),
  };
}

/** Average of the top N day scores, plus averages of the inputs that explain it. */
function dayValue(scored, i, cfg, ids) {
  const ranked = scored
    .filter((r) => (!ids || ids.includes(r.id)) && r.days[i]?.dayScore != null)
    .sort((a, b) => b.days[i].dayScore - a.days[i].dayScore)
    .slice(0, cfg.best_day.top_resorts_compared);
  if (!ranked.length) return null;
  const avg = (f) => {
    const v = ranked.map(f).filter((x) => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  return {
    value: Math.round(avg((r) => r.days[i].dayScore)),
    top: ranked[0],
    topScore: ranked[0].days[i].score,
    overnight: avg((r) => r.days[i].components.fresh_snow.value),
    wind: avg((r) => r.days[i].components.wind.value),
    sun: avg((r) => r.days[i].components.visibility.value),
    avalanche: ranked[0].days[i].components.avalanche.value,
    crowd: ranked[0].days[i].crowd,
    confidence: ranked[0].days[i].confidence.level,
  };
}

/**
 * Best-day suggestion for date index i: compare with the days either side and
 * return a note only when another day is clearly better.
 */
export function bestDay(scored, i, dates, cfg, ids = null, firstUsable = 0) {
  const b = cfg.best_day;
  const here = dayValue(scored, i, cfg, ids);
  if (!here) return null;
  const cands = [];
  for (let k = Math.max(firstUsable, i - b.days_either_side); k <= Math.min(dates.length - 1, i + b.days_either_side); k++) {
    if (k === i) continue;
    const there = dayValue(scored, k, cfg, ids);
    if (!there) continue;
    if (there.avalanche != null && there.avalanche >= b.never_suggest_from_avalanche_level) continue;
    const delta = there.value - here.value;
    const need = there.confidence === 'low' ? b.threshold_low_confidence : b.threshold;
    cands.push({ k, there, delta, need });
  }
  const best = cands.filter((c) => c.delta >= c.need).sort((a, b2) => b2.delta - a.delta)[0];
  const compared = cands.map((c) => ({ date: dates[c.k], value: c.there.value, topScore: c.there.topScore, delta: c.delta, confidence: c.there.confidence }));
  if (!best) {
    // Better by the normal threshold, but only on an uncertain forecast: say so, tentatively.
    const maybe = cands.filter((c) => c.delta >= b.threshold).sort((a, b2) => b2.delta - a.delta)[0];
    return {
      date: dates[i],
      value: here.value,
      topScore: here.topScore,
      better: null,
      maybe: maybe
        ? { date: dates[maybe.k], value: maybe.there.value, delta: maybe.delta, bestResort: { id: maybe.there.top.id, name: maybe.there.top.name }, note: `${dayName(dates[maybe.k])} may be better (best resort ${maybe.there.top.name} ${maybe.there.topScore} vs ${here.topScore} here), but its forecast is uncertain.` }
        : null,
      compared,
    };
  }
  const t = best.there;
  const why = [];
  if (t.overnight - here.overnight >= 5) why.push(`+${Math.round(t.overnight - here.overnight)} cm fresh snow`);
  if (here.wind != null && t.wind != null && here.wind - t.wind >= 15) why.push(`less wind (gusts ${Math.round(t.wind)} vs ${Math.round(here.wind)} km/h)`);
  if (t.sun - here.sun >= 2) why.push(`sunnier (${round(t.sun)} h vs ${round(here.sun)} h)`);
  const caveats = [];
  if (t.avalanche != null && here.avalanche != null && t.avalanche < here.avalanche) why.push(`lower avalanche risk (${t.avalanche} vs ${here.avalanche})`);
  if (t.avalanche != null && here.avalanche != null && t.avalanche > here.avalanche) caveats.push(`avalanche risk higher (${t.avalanche} vs ${here.avalanche})`);
  if (t.crowd.points < here.crowd.points) why.push('fewer crowds');
  const name = dayName(dates[best.k]);
  return {
    date: dates[i],
    value: here.value,
    topScore: here.topScore,
    better: {
      date: dates[best.k],
      value: t.value,
      topScore: t.topScore,
      delta: best.delta,
      bestResort: { id: t.top.id, name: t.top.name },
      confidence: t.confidence,
      reasons: why,
      caveats,
      note: `${name} looks better${why.length ? `: ${why.join(', ')}` : ''}. Best resort ${t.top.name} ${t.topScore} vs ${here.topScore} here (forecast confidence ${t.confidence}).${caveats.length ? ` Note: ${caveats.join(', ')}.` : ''}`,
    },
    compared,
  };
}

/** Dates for the views: tomorrow, the coming weekend, all days. */
export function views(dates, days, todayOver = false) {
  const sat = days.findIndex((d, k) => d.weekday === 6 && !(k === 0 && todayOver));
  const weekend = sat >= 0 ? [dates[sat], dates[sat + 1] ?? null] : [];
  return {
    today: dates[0],
    todayOver,
    tomorrow: dates[1] ?? null,
    weekend: weekend.filter(Boolean),
    weekendNote: sat >= 0 && !dates[sat + 1] ? 'Sunday is beyond the 7-day forecast' : sat < 0 ? 'No Saturday within the forecast' : null,
    days: dates,
  };
}

/** Score everything: per resort and day, recommendations and best-day notes for every date. */
export function scoreAll(data, cfg, ids = null) {
  const ctx = { cfg, days: data.days, nowIso: data.generatedAt };
  // After 16:00 today's skiing is over: don't suggest today as a better day.
  const todayOver = Number(String(data.nowLabel || '').slice(11, 13)) >= (cfg.wind.hours?.[1] ?? 16);
  const firstUsable = todayOver ? 1 : 0;
  const scored = data.resorts.map((r) => ({ id: r.id, name: r.name, days: r.days.map((_, i) => scoreResortDay(r, i, ctx)) }));
  const byDate = {};
  data.dates.forEach((date, i) => {
    byDate[date] = { ...recommendDay(scored, i, cfg, ids), bestDay: bestDay(scored, i, data.dates, cfg, ids, firstUsable), crowd: crowdPenalty(data.days[i], cfg) };
  });
  return { scored, byDate, views: views(data.dates, data.days, todayOver) };
}
