// Builds a candidate resort list: every French resort within the drive limit of
// Annecy, with summit and base points taken from the real top and bottom lift
// stations (OpenStreetMap), altitudes from a terrain model, ski area, avalanche
// massif and drive time. The result is reviewed by hand and copied into
// resorts/resorts.yaml, which is what the daily job reads.
//
// Usage: node pipeline/bootstrap-resorts.mjs <output-folder>
// Needs METEOFRANCE_API_KEY (for the massif outlines).

import { mkdir, writeFile } from 'node:fs/promises';
import YAML from 'yaml';
import { loadConfig } from './lib/config.mjs';
import { getJson } from './lib/http.mjs';
import { haversineKm, pointInGeometry, distanceToGeometryKm } from './lib/geo.mjs';

const OUT = process.argv[2] || 'out';
const KEY = process.env.METEOFRANCE_API_KEY || '';
const redact = (s) => (KEY ? String(s).split(KEY).join('***') : String(s));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LIFT_TYPES = new Set(['cable_car', 'gondola', 'mixed_lift', 'chair_lift', 'drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow', 'magic_carpet']);
const ASSIGN_RADIUS_KM = 8;

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

async function main() {
  const { pipeline: cfg } = await loadConfig();
  const home = cfg.home;
  await mkdir(OUT, { recursive: true });

  // 1. Every French resort from SkiRadar.
  console.log('SkiRadar…');
  const sr = await getJson(cfg.resort_feeds.skiradar_url, { timeoutMs: 90_000 });
  const stations = sr.stations.filter((s) => ['alpes-du-nord', 'alpes-du-sud'].includes(s.massif) && s.geo?.lat);
  const near = stations
    .map((s) => ({ s, km: haversineKm(home.lat, home.lon, s.geo.lat, s.geo.lng) }))
    .filter(({ s, km }) => km <= 220 && ((s.pistes?.remontees ?? s.neige?.remonteesTotal ?? 0) >= 2 || s.neige || (s.altitudes?.sommet ?? 0) >= 1500));
  console.log(`  ${stations.length} Alpine resorts, ${near.length} within 220 km straight line`);

  // 2. Drive times (public OSRM demo server, no traffic) in chunks.
  console.log('Drive times…');
  for (let i = 0; i < near.length; i += 80) {
    const chunk = near.slice(i, i + 80);
    const coords = [`${home.lon},${home.lat}`, ...chunk.map(({ s }) => `${s.geo.lng},${s.geo.lat}`)].join(';');
    const j = await getJson(`https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=duration,distance`, { timeoutMs: 60_000 });
    chunk.forEach((c, k) => {
      c.minutes = j.durations?.[0]?.[k + 1] != null ? Math.round(j.durations[0][k + 1] / 60) : null;
      c.roadKm = j.distances?.[0]?.[k + 1] != null ? Math.round(j.distances[0][k + 1] / 1000) : null;
    });
    await sleep(1500);
  }
  const kept = near.filter((c) => c.minutes != null && c.minutes <= cfg.max_drive_minutes);
  const justOut = near.filter((c) => c.minutes != null && c.minutes > cfg.max_drive_minutes && c.minutes <= cfg.max_drive_minutes + 40);
  console.log(`  ${kept.length} within ${cfg.max_drive_minutes} min`);

  // 3. Avalanche massif outlines.
  console.log('Massif outlines…');
  let massifs = [];
  if (KEY) {
    const gj = await getJson(`${cfg.avalanche.base_url}/liste-massifs`, { headers: { apikey: KEY }, redact, timeoutMs: 60_000 });
    massifs = gj.features.filter((f) => String(f.properties.mountain).startsWith('Alpes'));
  } else {
    console.log('  no METEOFRANCE_API_KEY: massifs left empty');
  }

  // 4. All lifts in the area from OpenStreetMap, in tiles, with backup servers.
  console.log('Lifts (OpenSkiData / OpenStreetMap)…');
  const lats = kept.map((c) => c.s.geo.lat);
  const lons = kept.map((c) => c.s.geo.lng);
  const [s0, w0, n0, e0] = [Math.min(...lats) - 0.1, Math.min(...lons) - 0.1, Math.max(...lats) + 0.1, Math.max(...lons) + 0.1];
  const tiles = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    tiles.push([s0 + ((n0 - s0) * i) / 3, w0 + ((e0 - w0) * j) / 3, s0 + ((n0 - s0) * (i + 1)) / 3, w0 + ((e0 - w0) * (j + 1)) / 3].map((x) => x.toFixed(4)).join(','));
  }
  let ways = [];
  try {
    // OpenSkiData (OpenStreetMap lifts, pre-processed by OpenSkiMap; ODbL). One file,
    // automated downloads allowed once a day, which is all this one-off job needs.
    const gj = await getJson('https://tiles.openskimap.org/geojson/lifts.geojson', { timeoutMs: 600_000, retries: 2 });
    const inBox = ([lon, lat]) => lat >= s0 && lat <= n0 && lon >= w0 && lon <= e0;
    ways = gj.features
      .filter((f) => f.geometry?.type === 'LineString' && f.geometry.coordinates.length >= 2 && inBox(f.geometry.coordinates[0]))
      .map((f) => ({
        type: 'way',
        tags: { aerialway: String(f.properties?.liftType || ''), name: f.properties?.name || null },
        // OpenSkiData coordinates may carry the altitude as a third value.
        geometry: f.geometry.coordinates.map(([lon, lat, ele]) => ({ lat, lon, ele: Number.isFinite(ele) ? ele : undefined })),
      }))
      .filter((w) => LIFT_TYPES.has(w.tags.aerialway));
    console.log(`  ${ways.length} lifts from OpenSkiData; sample coordinate: ${JSON.stringify(gj.features.find((f) => f.geometry?.type === 'LineString')?.geometry.coordinates[0])}`);
    if (!ways.length) throw new Error('no lifts in the area');
  } catch (err) {
    console.log(`  OpenSkiData unavailable (${String(err.message).slice(0, 80)}); trying Overpass`);
    const seen = new Set();
    ways = [];
    for (const [t, bbox] of tiles.entries()) {
      const els = await overpass(`[out:json][timeout:180];way["aerialway"](${bbox});out geom;`);
      for (const e of els) {
        if (e.type === 'way' && LIFT_TYPES.has(e.tags?.aerialway) && e.geometry?.length >= 2 && !seen.has(e.id)) {
          seen.add(e.id);
          ways.push(e);
        }
      }
      console.log(`  tile ${t + 1}/9: ${ways.length} lifts so far`);
      await sleep(2000);
    }
  }

  // 5. Lift end points, each given to the nearest resort centre within the radius.
  const endpoints = [];
  for (const w of ways) {
    for (const p of [w.geometry[0], w.geometry.at(-1)]) {
      let best = null;
      for (const c of kept) {
        const d = haversineKm(p.lat, p.lon, c.s.geo.lat, c.s.geo.lng);
        if (d <= ASSIGN_RADIUS_KM && (!best || d < best.d)) best = { c, d };
      }
      // Only lift ends near one of our resorts are needed.
      if (!best && !kept.some((c) => haversineKm(p.lat, p.lon, c.s.geo.lat, c.s.geo.lng) <= ASSIGN_RADIUS_KM)) continue;
      endpoints.push({ lat: p.lat, lon: p.lon, alt: p.ele, resort: best?.c.s.id ?? null, lift: w.tags.name || w.tags.aerialway, type: w.tags.aerialway });
    }
  }

  // 6. Terrain altitude of every end point (Open-Meteo elevation API, 100 per call).
  const missing = endpoints.filter((e) => !Number.isFinite(e.alt));
  console.log(`Altitudes: ${endpoints.length - missing.length} lift ends already have one, ${missing.length} to look up…`);
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100);
    const j = await getJson(`https://api.open-meteo.com/v1/elevation?latitude=${chunk.map((e) => e.lat.toFixed(5)).join(',')}&longitude=${chunk.map((e) => e.lon.toFixed(5)).join(',')}`);
    chunk.forEach((e, k) => (e.alt = j.elevation[k]));
    await sleep(300);
  }

  // 7. open-piste slugs, to cross-check lift counts.
  let opSlugs = [];
  try {
    const op = await getJson(`${cfg.resort_feeds.openpiste_url}/resorts`);
    opSlugs = op.map((r) => ({ slug: r.slug, key: norm(r.name) }));
  } catch (err) {
    console.log('  open-piste list failed:', err.message);
  }

  // 8. Assemble.
  const resorts = [];
  const notes = [];
  for (const c of kept.sort((a, b) => a.minutes - b.minutes)) {
    const s = c.s;
    const mine = endpoints.filter((e) => e.resort === s.id && Number.isFinite(e.alt));
    const top = s.altitudes?.sommet;
    const bottom = s.altitudes?.bas ?? s.altitudes?.village;
    let summit = null;
    let base = null;
    // Summit: any lift top within the radius (linked areas share lifts), the highest
    // one not above the listed summit; base: the lowest of the resort's own lifts.
    const around = endpoints.filter((e) => Number.isFinite(e.alt) && haversineKm(e.lat, e.lon, s.geo.lat, s.geo.lng) <= ASSIGN_RADIUS_KM);
    const pool = around.length ? around : mine;
    if (pool.length) {
      const capped = top ? pool.filter((e) => e.alt <= top + 100) : mine.length ? mine : pool;
      summit = (capped.length ? capped : pool).reduce((a, b) => (b.alt > a.alt ? b : a));
    }
    if (mine.length) {
      const floored = bottom ? mine.filter((e) => e.alt >= bottom - 150) : mine;
      base = (floored.length ? floored : mine).reduce((a, b) => (b.alt < a.alt ? b : a));
    }
    const village = { lat: +s.geo.lat.toFixed(5), lon: +s.geo.lng.toFixed(5), alt: s.altitudes?.village ?? null };
    const point = (p, fallbackAlt) => (p ? { lat: +p.lat.toFixed(5), lon: +p.lon.toFixed(5), alt: Math.round(p.alt) } : { lat: village.lat, lon: village.lon, alt: fallbackAlt ?? village.alt });

    const summitPt = point(summit, top);
    const basePt = point(base, bottom);

    let massif = null;
    for (const p of [summitPt, basePt, village]) {
      const hit = massifs.find((m) => pointInGeometry(p.lon, p.lat, m.geometry));
      if (hit) { massif = { id: hit.properties.code, name: hit.properties.title }; break; }
    }
    if (!massif && massifs.length) {
      const nearest = massifs
        .map((m) => ({ m, d: distanceToGeometryKm(summitPt.lon, summitPt.lat, m.geometry) }))
        .sort((a, b) => a.d - b.d)[0];
      if (nearest && nearest.d <= 15) massif = { id: nearest.m.properties.code, name: nearest.m.properties.title, nearest_km: +nearest.d.toFixed(1) };
    }

    const op = opSlugs.find((o) => o.slug === s.id) || opSlugs.find((o) => o.key === norm(s.name));

    const entry = {
      id: s.id,
      name: s.name,
      area: s.pistes?.domaineRelie || s.domaine || null,
      massif,
      drive: { minutes: c.minutes, km: c.roadKm },
      village,
      summit: summitPt,
      base: basePt,
      lifts: s.pistes?.remontees ?? null,
      piste_km: s.pistes?.km ?? null,
      area_km: s.pistes?.kmDomaineRelie ?? null,
      links: { official: s.siteOfficiel || null, skiradar: s.url },
      feeds: { skiradar: s.id, openpiste: op?.slug || null },
    };
    resorts.push(entry);

    const flags = [];
    if (!mine.length) flags.push('no OSM lifts found: village point used');
    if (top && summit && Math.abs(summit.alt - top) > 250) flags.push(`summit DEM ${Math.round(summit.alt)} m vs listed ${top} m`);
    if (bottom && base && Math.abs(base.alt - bottom) > 250) flags.push(`base DEM ${Math.round(base.alt)} m vs listed ${bottom} m`);
    if (!massif) flags.push('no massif');
    if (massif?.nearest_km) flags.push(`massif by nearest outline (${massif.nearest_km} km)`);
    if (!op) flags.push('not in open-piste');
    if (!s.neige) flags.push('no live bulletin in SkiRadar');
    notes.push({ id: s.id, name: s.name, minutes: c.minutes, massif: massif?.name, lifts: s.pistes?.remontees, liftsFound: mine.length / 2, summit: summitPt.alt, listedTop: top, base: basePt.alt, listedBottom: bottom, flags });
  }

  await writeFile(`${OUT}/endpoints.json`, JSON.stringify(endpoints.map((e) => ({ lat: +e.lat.toFixed(5), lon: +e.lon.toFixed(5), alt: e.alt, lift: e.lift, type: e.type }))));
  await writeFile(`${OUT}/skiradar-near.json`, JSON.stringify(kept.map((c) => ({ ...c.s, minutes: c.minutes, roadKm: c.roadKm }))));
  const header = `# Candidate resorts generated ${new Date().toISOString()} by pipeline/bootstrap-resorts.mjs.\n# Review, then copy the entries you want into resorts/resorts.yaml.\n`;
  await writeFile(`${OUT}/candidates.yaml`, header + YAML.stringify({ resorts }, { lineWidth: 0 }));
  const md = [
    `# Candidate resorts (${resorts.length} within ${cfg.max_drive_minutes} min)`,
    '',
    '| Resort | Drive | Massif | Lifts (OSM found) | Summit / listed | Base / listed | Flags |',
    '|---|---|---|---|---|---|---|',
    ...notes.map((n) => `| ${n.name} | ${n.minutes} min | ${n.massif ?? '–'} | ${n.lifts ?? '?'} (${n.liftsFound}) | ${n.summit} / ${n.listedTop ?? '?'} | ${n.base} / ${n.listedBottom ?? '?'} | ${n.flags.join('; ')} |`),
    '',
    `## Just outside the limit (up to +40 min)`,
    '',
    ...justOut.sort((a, b) => a.minutes - b.minutes).map((c) => `- ${c.s.name}: ${c.minutes} min`),
  ].join('\n');
  await writeFile(`${OUT}/candidates.md`, md + '\n');
  console.log(md);
}

// Public Overpass servers are often busy: try several, waiting longer each round.
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
async function overpass(query) {
  let lastErr;
  for (let round = 0; round < 2; round++) {
    for (const url of OVERPASS) {
      try {
        const j = await getJson(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(query),
          timeoutMs: 240_000,
          retries: 0,
        });
        return j.elements || [];
      } catch (err) {
        lastErr = err;
        console.log(`  ${new URL(url).host} failed (${String(err.message).slice(0, 80)})`);
      }
    }
    await sleep(15_000 * 2 ** round);
  }
  throw lastErr;
}

main().catch((err) => {
  console.error(redact(String(err?.stack || err)));
  process.exit(1);
});
