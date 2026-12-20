// One-off probe: calls every data source once and saves the raw replies,
// so the real parsers are written against real responses, not guesses.
// Usage: node pipeline/probe.mjs <output-folder>
// Needs METEOFRANCE_API_KEY in the environment for the avalanche bulletin.

import { mkdir, writeFile } from 'node:fs/promises';

const OUT = process.argv[2] || 'probe-out';
const UA = 'ski-dashboard/0.1 (+https://github.com/EchoPlayer/ski-dashboard)';
const MF_KEY = process.env.METEOFRANCE_API_KEY || '';

// Test points: La Clusaz village, plus a few resorts for the drive-time test.
const ANNECY = { lat: 45.8992, lon: 6.1294 };
const CLUSAZ = { lat: 45.9045, lon: 6.4235 };
const DRIVE_TEST = [
  ['La Clusaz', 45.9045, 6.4235],
  ['Val Thorens', 45.2977, 6.58],
  ['Les 2 Alpes', 45.0058, 6.1239],
  ['Serre Chevalier', 44.9387, 6.5543],
  ['Bonneval-sur-Arc', 45.3722, 7.0464],
];

const HOURLY = [
  'temperature_2m', 'precipitation', 'rain', 'snowfall', 'snow_depth',
  'freezing_level_height', 'wind_speed_10m', 'wind_gusts_10m', 'cloud_cover',
  'cloud_cover_low', 'cloud_cover_mid', 'sunshine_duration', 'visibility', 'weather_code',
].join(',');

const FORECAST_MODELS = [
  'best_match', 'meteofrance_seamless', 'meteofrance_arome_france_hd',
  'meteofrance_arome_france', 'meteofrance_arpege_europe', 'ecmwf_ifs025',
  'ecmwf_ifs', 'ecmwf_aifs025_single', 'icon_seamless', 'icon_d2', 'icon_eu',
  'gfs_seamless',
];
const ENSEMBLE_MODELS = ['ecmwf_ifs025', 'ecmwf_aifs025', 'icon_seamless', 'icon_eu', 'icon_global'];
const META_DIRS = [
  'meteofrance_arome_france_hd', 'meteofrance_arome_france0025', 'meteofrance_arpege_europe',
  'ecmwf_ifs025', 'ecmwf_ifs', 'dwd_icon_d2', 'dwd_icon_eu',
];

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function redact(s) {
  return MF_KEY ? String(s).split(MF_KEY).join('***') : String(s);
}

function guessExt(ct = '') {
  if (ct.includes('json')) return 'json';
  if (ct.includes('xml')) return 'xml';
  if (ct.includes('pdf')) return 'pdf';
  if (ct.includes('calendar')) return 'ics';
  if (ct.includes('html')) return 'html';
  return 'txt';
}

// Compact description of a JSON value: keys, types, array lengths, first item.
function shape(v, depth = 0) {
  if (depth > 5) return '…';
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    if (typeof v[0] !== 'object' || v[0] === null) {
      const nonNull = v.filter((x) => x !== null).length;
      return `[${v.length} × ${typeof v[0]}; non-null ${nonNull}; e.g. ${JSON.stringify(v.find((x) => x !== null) ?? null)}]`;
    }
    return { [`[${v.length} items, first]`]: shape(v[0], depth + 1) };
  }
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v).slice(0, 80)) o[k] = shape(x, depth + 1);
    return o;
  }
  return typeof v === 'string' && v.length > 120 ? v.slice(0, 120) + '…' : v;
}

// For Open-Meteo replies: per variable, how many hourly values exist and when they stop.
function coverage(j) {
  const blocks = Array.isArray(j) ? j : [j];
  return blocks.map((b) => {
    const h = b.hourly || {};
    const times = h.time || [];
    const vars = {};
    for (const [k, arr] of Object.entries(h)) {
      if (k === 'time' || !Array.isArray(arr)) continue;
      let n = 0, last = null, sum = 0, isNum = false;
      arr.forEach((x, i) => {
        if (x !== null && x !== undefined) { n++; last = times[i]; if (typeof x === 'number') { sum += x; isNum = true; } }
      });
      vars[k] = { nonNull: `${n}/${arr.length}`, lastTime: last, ...(isNum ? { sum: +sum.toFixed(2) } : {}) };
    }
    return { elevation: b.elevation, lat: b.latitude, lon: b.longitude, firstTime: times[0], lastTime: times.at(-1), vars };
  });
}

async function probe(name, url, { headers = {}, method = 'GET', body, maxSave = 6_000_000, ext, analyse } = {}) {
  const t0 = Date.now();
  const rec = { name, method, url: redact(url) };
  try {
    const res = await fetch(url, {
      method, body,
      headers: { 'User-Agent': UA, Accept: '*/*', ...headers },
      signal: AbortSignal.timeout(90_000),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    rec.status = res.status;
    rec.ms = Date.now() - t0;
    rec.bytes = buf.length;
    rec.contentType = res.headers.get('content-type');
    rec.headers = {};
    for (const h of ['x-ratelimit-limit', 'x-ratelimit-remaining', 'retry-after', 'last-modified', 'etag', 'cache-control', 'date']) {
      if (res.headers.get(h)) rec.headers[h] = res.headers.get(h);
    }
    const e = ext || guessExt(rec.contentType || '');
    rec.file = `${name}.${e}`;
    rec.truncated = buf.length > maxSave;
    await writeFile(`${OUT}/${rec.file}`, buf.subarray(0, maxSave));
    const text = buf.toString('utf8');
    if (e === 'json') {
      try {
        const j = JSON.parse(text);
        rec.shape = shape(j);
        if (analyse) rec.analysis = analyse(j);
      } catch (err) {
        rec.parseError = String(err.message);
      }
    } else {
      rec.preview = redact(text.slice(0, 600));
    }
  } catch (err) {
    rec.error = redact(String(err?.cause?.message || err?.message || err));
    rec.ms = Date.now() - t0;
  }
  results.push(rec);
  console.log(`${String(rec.status ?? 'ERR').padEnd(4)} ${String(rec.ms).padStart(6)}ms  ${name}${rec.error ? '  ' + rec.error : ''}`);
  return rec;
}

const qs = (o) => new URLSearchParams(o).toString();

async function main() {
  await mkdir(OUT, { recursive: true });

  // 1. Open-Meteo: which model names work, and which variables each one fills.
  for (const m of FORECAST_MODELS) {
    await probe(`om_model_${m}`, `https://api.open-meteo.com/v1/forecast?${qs({
      latitude: CLUSAZ.lat, longitude: CLUSAZ.lon, elevation: 2400,
      hourly: HOURLY, models: m, past_days: 2, forecast_days: 8, timezone: 'Europe/Paris',
    })}`, { analyse: coverage });
    await sleep(300);
  }

  // 2. Does snowfall change with the altitude we pass? Same point, three altitudes.
  for (const m of ['meteofrance_seamless', 'ecmwf_ifs025', 'icon_seamless']) {
    await probe(`om_elevation_effect_${m}`, `https://api.open-meteo.com/v1/forecast?${qs({
      latitude: [CLUSAZ.lat, CLUSAZ.lat, CLUSAZ.lat].join(','),
      longitude: [CLUSAZ.lon, CLUSAZ.lon, CLUSAZ.lon].join(','),
      elevation: '1000,1800,2600',
      hourly: 'temperature_2m,precipitation,rain,snowfall,freezing_level_height',
      models: m, past_days: 7, forecast_days: 7, timezone: 'Europe/Paris',
    })}`, { analyse: coverage });
    await sleep(300);
  }

  // 3. Several models + several points in one request: reply format.
  await probe('om_multi', `https://api.open-meteo.com/v1/forecast?${qs({
    latitude: `${CLUSAZ.lat},45.2977`, longitude: `${CLUSAZ.lon},6.58`, elevation: '2400,3000',
    hourly: 'snowfall,wind_gusts_10m', daily: 'snowfall_sum,wind_gusts_10m_max,sunshine_duration',
    models: 'meteofrance_seamless,ecmwf_ifs025', past_days: 1, forecast_days: 7, timezone: 'Europe/Paris',
  })}`, { analyse: coverage });

  // 4. Ensembles (forecast confidence).
  for (const m of ENSEMBLE_MODELS) {
    await probe(`ens_${m}`, `https://ensemble-api.open-meteo.com/v1/ensemble?${qs({
      latitude: CLUSAZ.lat, longitude: CLUSAZ.lon, elevation: 2400,
      hourly: 'snowfall,wind_gusts_10m', models: m, forecast_days: 7, timezone: 'Europe/Paris',
    })}`, {
      analyse: (j) => {
        const h = j.hourly || {};
        const keys = Object.keys(h).filter((k) => k !== 'time');
        return { variables: keys.length, sampleKeys: keys.slice(0, 6), hours: (h.time || []).length };
      },
    });
    await sleep(300);
  }

  // 5. Model run times (to skip unchanged runs) and the elevation (DEM) API.
  for (const d of META_DIRS) await probe(`om_meta_${d}`, `https://api.open-meteo.com/data/${d}/static/meta.json`);
  await probe('om_elevation_api', `https://api.open-meteo.com/v1/elevation?latitude=45.9045,45.8833,45.2977&longitude=6.4235,6.4706,6.58`);

  // 6. Météo-France avalanche bulletin.
  const BRA = 'https://public-api.meteofrance.fr/public/DPBRA/v1';
  if (!MF_KEY) {
    results.push({ name: 'bra', skipped: 'METEOFRANCE_API_KEY secret not set' });
    console.log('SKIP bra (no key)');
  } else {
    const h = { apikey: MF_KEY };
    const first = await probe('bra_liste_massifs', `${BRA}/liste-massifs`, { headers: h });
    if (first.status === 401 || first.status === 403) {
      await probe('bra_liste_massifs_queryparam', `${BRA}/liste-massifs?apikey=${MF_KEY}`);
    }
    for (const id of [2, 3, 1]) {
      await probe(`bra_massif_${id}_xml`, `${BRA}/massif/BRA?${qs({ 'id-massif': id, format: 'xml' })}`, { headers: h, ext: 'xml' });
      await sleep(1500);
    }
  }

  // 7. Resort-reported data.
  const sr = await probe('skiradar_page1', `https://api.skiradar.fr/api/v1/geo-feed?${qs({ niche: 'montagne', limit: 500 })}`);
  if (sr.shape && JSON.stringify(sr.shape).includes('totalPages')) {
    await probe('skiradar_page2', `https://api.skiradar.fr/api/v1/geo-feed?${qs({ niche: 'montagne', limit: 500, page: 2 })}`);
  }
  const OP = 'https://open-piste.raed.workers.dev';
  await probe('openpiste_health', `${OP}/health`);
  await probe('openpiste_openapi', `${OP}/openapi.json`);
  const op = await probe('openpiste_resorts', `${OP}/resorts`);
  try {
    const { readFile } = await import('node:fs/promises');
    const list = JSON.parse(await readFile(`${OUT}/${op.file}`, 'utf8'));
    const arr = Array.isArray(list) ? list : list.resorts || list.data || [];
    const slugs = arr.map((r) => r.slug || r.id).filter(Boolean);
    for (const want of ['clusaz', 'val-thorens', 'flaine']) {
      const s = slugs.find((x) => String(x).includes(want));
      if (s) await probe(`openpiste_resort_${want}`, `${OP}/resorts/${s}`);
    }
  } catch (err) {
    results.push({ name: 'openpiste_resort', error: String(err.message) });
  }

  // 8. School and public holidays.
  await probe('holidays_school', `https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records?${qs({
    where: 'annee_scolaire="2026-2027"', limit: 100,
  })}`);
  await probe('holidays_public', 'https://calendrier.api.gouv.fr/jours-feries/metropole.json');

  // 9. OpenStreetMap lifts near La Clusaz (to find summit/base points).
  await probe('overpass_lifts_clusaz', 'https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(`[out:json][timeout:60];way["aerialway"](around:5000,${CLUSAZ.lat},${CLUSAZ.lon});out geom;`),
  });

  // 10. Drive times from Annecy (public OSRM demo server, one request).
  const coords = [[ANNECY.lat, ANNECY.lon], ...DRIVE_TEST.map(([, la, lo]) => [la, lo])].map(([la, lo]) => `${lo},${la}`).join(';');
  await probe('osrm_drive_times', `https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=duration,distance`, {
    analyse: (j) => DRIVE_TEST.map(([n], i) => ({
      resort: n,
      minutes: j.durations?.[0]?.[i + 1] != null ? Math.round(j.durations[0][i + 1] / 60) : null,
      km: j.distances?.[0]?.[i + 1] != null ? Math.round(j.distances[0][i + 1] / 1000) : null,
    })),
  });

  // Summary files.
  await writeFile(`${OUT}/summary.json`, JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2));
  const lines = ['| Source | Status | Time | Size | Note |', '|---|---|---|---|---|'];
  for (const r of results) {
    lines.push(`| ${r.name} | ${r.status ?? (r.skipped ? 'skipped' : 'error')} | ${r.ms ?? ''} ms | ${r.bytes ?? ''} | ${(r.error || r.skipped || '').replace(/\|/g, '/')} |`);
  }
  await writeFile(`${OUT}/summary.md`, `# Probe ${new Date().toISOString()}\n\n${lines.join('\n')}\n`);
  console.log('\nDone. Results in', OUT);
}

main().catch((err) => {
  console.error(redact(String(err?.stack || err)));
  process.exit(1);
});
