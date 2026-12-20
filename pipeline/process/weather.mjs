// Turns raw model output into what the app and the score need:
// one blended hourly series per point, our own rain/snow split, daily
// summaries (with the fresh-snow timing windows) and recent snowfall totals.
//
// Open-Meteo hourly accumulations (precipitation, sunshine) at label "10:00"
// cover 09:00–10:00, so a window (A, B] includes labels after A up to B.

import { curve, round, percentile } from '../lib/curve.mjs';
import { addDays } from '../lib/time.mjs';

/** Snow fraction 0..1 from temperature. */
export function snowFraction(tempC, split) {
  if (tempC == null) return null;
  const lo = split.all_snow_below_c;
  const hi = split.all_rain_above_c;
  return tempC <= lo ? 1 : tempC >= hi ? 0 : (hi - tempC) / (hi - lo);
}

/** cm of snow from one hour of precipitation at a temperature. */
export function snowFromPrecip(precipMm, tempC, split) {
  if (precipMm == null || tempC == null) return null;
  if (precipMm <= 0) return 0;
  return precipMm * snowFraction(tempC, split) * curve(split.cm_per_mm, tempC);
}

/**
 * Blend one point's models into a single hourly series: the primary model
 * (Météo-France) wherever it has data, the fallback (ECMWF) elsewhere and for
 * variables the primary lacks; freezing level from its own model.
 */
export function blendPoint(pt, { primary, fallback, freezingModel }, split, alt = null) {
  const P = pt.models[primary];
  const F = pt.models[fallback];
  const Z = freezingModel ? pt.models[freezingModel] : null;
  const s = {
    time: pt.time, source: [], temp: [], precip: [], snow: [], rain: [], gust: [], freeWind: [],
    cloudLow: [], cloudMid: [], sun: [], freezingLevel: [], modelSnowDepth: [],
  };
  const perModelSnow = {};
  for (const [m, d] of Object.entries(pt.models)) {
    perModelSnow[m] = d.precipitation ? d.precipitation.map((p, i) => snowFromPrecip(p, d.temperature_2m?.[i], split)) : null;
  }
  for (let i = 0; i < pt.time.length; i++) {
    const usePrimary = P?.temperature_2m?.[i] != null && P?.precipitation?.[i] != null;
    const main = usePrimary ? P : F;
    const pick = (v) => main?.[v]?.[i] ?? F?.[v]?.[i] ?? null;
    const temp = pick('temperature_2m');
    const precip = pick('precipitation');
    const frac = snowFraction(temp, split);
    s.source.push(usePrimary ? primary : main?.temperature_2m?.[i] != null ? fallback : null);
    s.temp.push(temp);
    s.precip.push(precip);
    s.snow.push(snowFromPrecip(precip, temp, split));
    s.rain.push(precip != null && frac != null ? precip * (1 - frac) : null);
    s.gust.push(pick('wind_gusts_10m'));
    // Free-air wind at the point's altitude, between ~1500 m (850 hPa) and ~3000 m (700 hPa).
    const w850 = pick('wind_speed_850hPa');
    const w700 = pick('wind_speed_700hPa');
    const t = alt == null ? 0.5 : Math.min(1, Math.max(0, (alt - 1500) / 1500));
    s.freeWind.push(w850 != null && w700 != null ? w850 * (1 - t) + w700 * t : w700 ?? w850 ?? null);
    s.cloudLow.push(pick('cloud_cover_low'));
    s.cloudMid.push(pick('cloud_cover_mid'));
    s.sun.push(pick('sunshine_duration'));
    s.freezingLevel.push(Z?.freezing_level_height?.[i] ?? pick('freezing_level_height'));
    s.modelSnowDepth.push(F?.snow_depth?.[i] ?? Z?.snow_depth?.[i] ?? null);
  }
  return { series: s, perModelSnow };
}

const lbl = (date, h) => `${date}T${String(h).padStart(2, '0')}:00`;

function indexer(times) {
  return (from, to) => {
    // labels L with from < L <= to (string comparison works on this format)
    const out = [];
    for (let i = 0; i < times.length; i++) if (times[i] > from && times[i] <= to) out.push(i);
    return out;
  };
}

const sum = (arr, idx) => {
  let t = 0;
  let n = 0;
  for (const i of idx) if (arr[i] != null) { t += arr[i]; n++; }
  return n ? t : null;
};
const mean = (arr, idx) => {
  const v = idx.map((i) => arr[i]).filter((x) => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const max = (arr, idx) => {
  const v = idx.map((i) => arr[i]).filter((x) => x != null);
  return v.length ? Math.max(...v) : null;
};
const min = (arr, idx) => {
  const v = idx.map((i) => arr[i]).filter((x) => x != null);
  return v.length ? Math.min(...v) : null;
};

/**
 * Daily summary for each date, including the fresh-snow timing windows the
 * score uses (they tile time without gaps):
 *   overnight          (D-1 16:00, D 09:00]
 *   dayBefore          (D-1 09:00, D-1 16:00]
 *   twoDaysBefore      (D-2 09:00, D-1 09:00]
 *   threeDaysBefore    (D-3 09:00, D-2 09:00]
 *   duringTheDay       (D 09:00, D 13:00]
 */
export function dailySummaries(blend, dates, { dayHours = [9, 16] } = {}) {
  const { series: s, perModelSnow } = blend;
  const win = indexer(s.time);
  const [h0, h1] = dayHours;
  return dates.map((D) => {
    const D1 = addDays(D, -1);
    const D2 = addDays(D, -2);
    const D3 = addDays(D, -3);
    const wholeDay = win(lbl(D, 0), lbl(addDays(D, 1), 0));
    const skiAccum = win(lbl(D, h0), lbl(D, h1)); // accumulations during ski hours
    const skiInst = win(lbl(D, h0 - 1), lbl(D, h1)); // instantaneous values 09:00..16:00
    const models = {};
    for (const [m, arr] of Object.entries(perModelSnow)) {
      if (!arr) continue;
      const v = sum(arr, wholeDay);
      if (v != null) models[m] = round(v, 1);
    }
    const sources = [...new Set(wholeDay.map((i) => s.source[i]).filter(Boolean))];
    const cloud = skiInst.map((i) => (s.cloudLow[i] == null && s.cloudMid[i] == null ? null : Math.max(s.cloudLow[i] ?? 0, s.cloudMid[i] ?? 0)));
    return {
      date: D,
      sources,
      snowCm: round(sum(s.snow, wholeDay)),
      precipMm: round(sum(s.precip, wholeDay)),
      rainMm: round(sum(s.rain, wholeDay)),
      snowByModel: models,
      windows: {
        overnight: round(sum(s.snow, win(lbl(D1, 16), lbl(D, 9)))),
        dayBefore: round(sum(s.snow, win(lbl(D1, 9), lbl(D1, 16)))),
        twoDaysBefore: round(sum(s.snow, win(lbl(D2, 9), lbl(D1, 9)))),
        threeDaysBefore: round(sum(s.snow, win(lbl(D3, 9), lbl(D2, 9)))),
        duringTheDay: round(sum(s.snow, win(lbl(D, 9), lbl(D, 13)))),
        skiHours: round(sum(s.snow, skiAccum)),
        rainLast48h: round(sum(s.rain, win(lbl(D2, 9), lbl(D, 9)))),
      },
      tempMin: round(min(s.temp, wholeDay)),
      tempMax: round(max(s.temp, wholeDay)),
      tempSkiHours: round(mean(s.temp, skiInst)),
      gustMaxKmh: round(max(s.gust, skiAccum), 0),
      freeWindMaxKmh: round(max(s.freeWind, skiInst), 0),
      freeWindMeanKmh: round(mean(s.freeWind, skiInst), 0),
      sunHours: round((sum(s.sun, skiAccum) ?? 0) / 3600),
      cloudPct: round(mean(cloud, cloud.map((_, i) => i)), 0),
      freezingLevelM: round(mean(s.freezingLevel, skiInst), -1),
      freezingLevelMaxM: round(max(s.freezingLevel, wholeDay), -1),
      modelSnowDepthCm: round(mean(s.modelSnowDepth, skiInst) != null ? mean(s.modelSnowDepth, skiInst) * 100 : null, 0),
    };
  });
}

/** Snow and rain over the last 24 h, 48 h and 7 days, and the last real snowfall. */
export function recentSnow(blend, nowLabel) {
  const { series: s } = blend;
  const win = indexer(s.time);
  const back = (h) => {
    const d = new Date(`${nowLabel}:00Z`);
    d.setUTCHours(d.getUTCHours() - h);
    return d.toISOString().slice(0, 16);
  };
  const totals = {
    last24hCm: round(sum(s.snow, win(back(24), nowLabel))),
    last48hCm: round(sum(s.snow, win(back(48), nowLabel))),
    last7dCm: round(sum(s.snow, win(back(168), nowLabel))),
    last48hRainMm: round(sum(s.rain, win(back(48), nowLabel))),
  };
  // Last calendar day (up to now) with at least 2 cm.
  let last = null;
  const days = [...new Set(s.time.filter((t) => t <= nowLabel).map((t) => t.slice(0, 10)))].reverse();
  for (const d of days) {
    const cm = sum(s.snow, win(lbl(d, 0), lbl(addDays(d, 1), 0) > nowLabel ? nowLabel : lbl(addDays(d, 1), 0)));
    if (cm != null && cm >= 2) {
      last = { date: d, cm: round(cm) };
      break;
    }
  }
  return { ...totals, lastSnowfall: last, oldestDataDay: days.at(-1) || null };
}

/**
 * Reduce an ensemble reply to per-day member totals (small enough to store):
 * { date: { precip: [mm per member, sorted], gust: [max gust 09–16 per member, sorted] } }
 */
export function ensembleDaily(ens) {
  if (!ens?.precipitation?.length) return null;
  const dates = [...new Set(ens.time.map((t) => t.slice(0, 10)))];
  const win = indexer(ens.time);
  const out = {};
  for (const D of dates) {
    const idx = win(lbl(D, 0), lbl(addDays(D, 1), 0));
    const ski = idx.filter((i) => {
      const h = Number(ens.time[i].slice(11, 13));
      return h >= 10 && h <= 16;
    });
    if (idx.length < 20) continue; // incomplete day at the end of the range
    out[D] = {
      precip: ens.precipitation.map((m) => round(idx.reduce((t, i) => t + (m[i] ?? 0), 0))).sort((a, b) => a - b),
      gust: ens.gusts.map((m) => round(Math.max(0, ...ski.map((i) => m[i] ?? 0)), 0)).sort((a, b) => a - b),
    };
  }
  return out;
}

/**
 * Spread per day from the stored member totals, converted from mm of water to
 * cm of snow with the blended forecast's own snow/water ratio for that day.
 */
export function ensembleSpread(ensDaily, day) {
  const e = ensDaily?.[day.date];
  if (!e) return null;
  // The ensemble runs on a 25 km grid and under-reads mountain precipitation, so
  // only its relative spread is used, scaled around our own forecast.
  const p10 = percentile(e.precip, 0.1);
  const p50 = percentile(e.precip, 0.5);
  const p90 = percentile(e.precip, 0.9);
  const ratio = day.precipMm > 0.3 ? day.snowCm / day.precipMm : 0;
  const scale = (p) => (p50 > 0.5 ? (day.snowCm ?? 0) * (p / p50) : p * ratio);
  return {
    members: e.precip.length,
    snowP10: round(scale(p10)),
    snowP50: round(day.snowCm ?? 0),
    snowP90: round(scale(p90)),
    precipP10: round(percentile(e.precip, 0.1)),
    precipP90: round(percentile(e.precip, 0.9)),
    gustP50: round(percentile(e.gust, 0.5), 0),
    gustP90: round(percentile(e.gust, 0.9), 0),
  };
}

/** Compact copy of a blend for storage (1 decimal, no source names per hour). */
export function packBlend(blend) {
  const r = (a) => a.map((x) => (x == null ? null : Math.round(x * 10) / 10));
  const s = blend.series;
  const series = { time: s.time, source: s.source };
  for (const k of Object.keys(s)) if (k !== 'time' && k !== 'source') series[k] = r(s[k]);
  const perModelSnow = Object.fromEntries(Object.entries(blend.perModelSnow).map(([m, a]) => [m, a ? r(a) : null]));
  return { series, perModelSnow };
}
