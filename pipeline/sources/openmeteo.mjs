// Open-Meteo forecasts (free, no key, CC BY 4.0).
// Points are sent in batches; each point carries its own altitude so temperatures
// are adjusted to it. Rain/snow is split later (see process/weather.mjs).

import { getJson } from '../lib/http.mjs';
import { unixToIso } from '../lib/time.mjs';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const ENSEMBLE_URL = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 10 variables: more than 10 counts as extra calls against the free limit.
// Visibility is left out: ECMWF's value at a summit point reports valley fog
// (a sea of clouds below the summit read as 100 m visibility on a sunny day).
// Free-air wind at 850 hPa (~1500 m) and 700 hPa (~3000 m) is fetched because
// the 10 m model wind over smoothed terrain is far too light for ridges.
export const HOURLY_VARS = [
  'temperature_2m', 'precipitation', 'wind_gusts_10m', 'cloud_cover_low', 'cloud_cover_mid',
  'sunshine_duration', 'freezing_level_height', 'snow_depth', 'wind_speed_850hPa', 'wind_speed_700hPa',
];

// Folders that publish each model's last run time (checked on 20 Dec 2026).
export const MODEL_META = {
  meteofrance_seamless: ['meteofrance_arome_france_hd', 'meteofrance_arome_france0025', 'meteofrance_arpege_europe'],
  ecmwf_ifs: ['ecmwf_ifs'],
  icon_seamless: ['dwd_icon_d2', 'dwd_icon_eu'],
  ecmwf_ifs025: ['ecmwf_ifs025'],
};

/** Last run times of the models we use: { folder: { initialisedAt, availableAt } }. */
export async function fetchModelRuns(models) {
  const dirs = [...new Set(models.flatMap((m) => MODEL_META[m] || []))];
  const out = {};
  await Promise.all(
    dirs.map(async (d) => {
      try {
        const j = await getJson(`https://api.open-meteo.com/data/${d}/static/meta.json`, { retries: 1, timeoutMs: 15_000 });
        out[d] = { initialisedAt: unixToIso(j.last_run_initialisation_time), availableAt: unixToIso(j.last_run_availability_time) };
      } catch {
        out[d] = null;
      }
    }),
  );
  return out;
}

/** True when any model has a run newer than the time we last downloaded. */
export function hasNewRun(runs, lastFetchedAt) {
  if (!lastFetchedAt) return true;
  return Object.values(runs).some((r) => r?.availableAt && r.availableAt > lastFetchedAt);
}

/**
 * Fetch hourly forecasts for points.
 * @param {{key:string, lat:number, lon:number, alt:number}[]} points
 * @param {string[]} models
 * @returns {Promise<Record<string, {grid:{lat:number,lon:number}, time:string[], models:Record<string, Record<string, (number|null)[]>>}>>}
 */
export async function fetchForecast(points, models, { pastDays, forecastDays, batchSize = 40 }) {
  const out = {};
  for (let i = 0; i < points.length; i += batchSize) {
    const batch = points.slice(i, i + batchSize);
    const params = new URLSearchParams({
      latitude: batch.map((p) => p.lat.toFixed(4)).join(','),
      longitude: batch.map((p) => p.lon.toFixed(4)).join(','),
      elevation: batch.map((p) => Math.round(p.alt)).join(','),
      hourly: HOURLY_VARS.join(','),
      models: models.join(','),
      past_days: String(pastDays),
      forecast_days: String(forecastDays),
      timezone: 'Europe/Paris',
    });
    const j = await getJson(`${FORECAST_URL}?${params}`, { timeoutMs: 150_000, retries: 3 });
    const blocks = Array.isArray(j) ? j : [j];
    if (blocks.length !== batch.length) throw new Error(`Open-Meteo returned ${blocks.length} locations for ${batch.length} requested`);
    blocks.forEach((b, k) => {
      out[batch[k].key] = { grid: { lat: b.latitude, lon: b.longitude }, time: b.hourly.time, models: splitByModel(b.hourly, models) };
    });
    if (i + batchSize < points.length) await sleep(1000);
  }
  return out;
}

// With one model the keys are plain ("snow_depth"); with several they carry the
// model name ("snow_depth_ecmwf_ifs").
function splitByModel(hourly, models) {
  const res = {};
  for (const m of models) {
    res[m] = {};
    for (const v of HOURLY_VARS) {
      res[m][v] = models.length === 1 ? hourly[v] ?? null : hourly[`${v}_${m}`] ?? null;
    }
  }
  return res;
}

/**
 * Ensemble forecast (51 ECMWF members) of precipitation and gusts, for confidence.
 * Returns per point: { time, precipitation: number[][] (member × hour), gusts: number[][] }.
 */
export async function fetchEnsemble(points, model, { forecastDays, batchSize = 20 }) {
  const out = {};
  for (let i = 0; i < points.length; i += batchSize) {
    const batch = points.slice(i, i + batchSize);
    const params = new URLSearchParams({
      latitude: batch.map((p) => p.lat.toFixed(4)).join(','),
      longitude: batch.map((p) => p.lon.toFixed(4)).join(','),
      elevation: batch.map((p) => Math.round(p.alt)).join(','),
      hourly: 'precipitation,wind_gusts_10m',
      models: model,
      forecast_days: String(forecastDays),
      timezone: 'Europe/Paris',
    });
    const j = await getJson(`${ENSEMBLE_URL}?${params}`, { timeoutMs: 120_000, retries: 3 });
    const blocks = Array.isArray(j) ? j : [j];
    blocks.forEach((b, k) => {
      const h = b.hourly;
      const members = (prefix) => Object.keys(h).filter((key) => key === prefix || key.startsWith(`${prefix}_member`)).map((key) => h[key]);
      out[batch[k].key] = { time: h.time, precipitation: members('precipitation'), gusts: members('wind_gusts_10m') };
    });
    if (i + batchSize < points.length) await sleep(1500);
  }
  return out;
}
