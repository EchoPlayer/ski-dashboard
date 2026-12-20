// Main data job: fetch every source, keep the last good value when one fails,
// combine everything per resort, and write the files the app reads.
//
// Usage: node pipeline/run.mjs <output-folder> [previous-data-folder]
// The previous folder is the last published data (the "data" branch); it is
// used when a source fails and to skip downloads that would not change anything.

import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig, loadResorts } from './lib/config.mjs';
import { runSource as runSourceOnline } from './lib/sourceRun.mjs';
import { parisDate, parisHour, addDays, hoursBetween } from './lib/time.mjs';
import { fetchModelRuns, hasNewRun, fetchForecast, fetchEnsemble } from './sources/openmeteo.mjs';
import { fetchBulletins, keyExpiry } from './sources/bra.mjs';
import { fetchSkiRadar, fetchOpenPiste, fetchOpenPisteDetails } from './sources/resortFeeds.mjs';
import { fetchHolidays } from './sources/holidays.mjs';
import { blendPoint, ensembleDaily, packBlend } from './process/weather.mjs';
import { buildResorts, massifsByDate } from './process/merge.mjs';
import { writeReport } from './report.mjs';
import { scoreAll } from './scoring/score.mjs';
import { runAlerts } from './alerts.mjs';
import { loadYaml } from './lib/config.mjs';

const OUT = process.argv[2] || 'out';
const PREV = process.argv[3] || 'prev';
const KEY = process.env.METEOFRANCE_API_KEY || '';
const FORCE = process.env.FORCE_REFRESH === '1';
// OFFLINE=1: no downloads, recompute everything from the previous data (for development).
const OFFLINE = process.env.OFFLINE === '1';

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function runSource(name, fn, previous) {
  if (OFFLINE) return previous ? { ...previous, reused: true } : { ok: false, stale: true, data: null, error: 'offline' };
  return runSourceOnline(name, fn, previous);
}

async function main() {
  const started = Date.now();
  const { pipeline: cfg, scoring } = await loadConfig();
  const resorts = await loadResorts();
  const today = parisDate();
  const nowLabel = parisHour();
  const dates = Array.from({ length: cfg.forecast.forecast_days }, (_, i) => addDays(today, i));
  console.log(`Run for ${today} (${nowLabel} Paris), ${resorts.length} resorts`);

  await mkdir(path.join(OUT, 'resorts'), { recursive: true });
  const prev = (await readJson(path.join(PREV, 'latest.json'))) || {};
  const prevCache = (await readJson(path.join(PREV, 'cache.json'))) || {};
  const prevSources = prev.sources || {};

  // Previous per-resort weather (blends + ensemble), for reuse or fallback.
  const prevResortFiles = {};
  try {
    for (const f of await readdir(path.join(PREV, 'resorts'))) {
      if (f.endsWith('.json')) prevResortFiles[f.slice(0, -5)] = await readJson(path.join(PREV, 'resorts', f));
    }
  } catch {
    /* first run */
  }
  const prevBlends = Object.fromEntries(Object.entries(prevResortFiles).filter(([, v]) => v?.summit).map(([k, v]) => [k, { summit: v.summit, base: v.base }]));
  const prevEnsembles = Object.fromEntries(Object.entries(prevResortFiles).filter(([, v]) => v?.ensemble).map(([k, v]) => [k, v.ensemble]));

  const sources = {};
  const fc = cfg.forecast;
  const allModels = [...new Set([...fc.summit_models, ...fc.base_models, cfg.ensemble.model])];

  console.log('Sources:');
  // 1. Model run times (cheap): decide whether the forecast needs downloading.
  const runs = OFFLINE ? {} : await fetchModelRuns(allModels);
  const prevFc = prevSources.forecast;
  const forecastDue =
    OFFLINE ||
    FORCE || !prevFc?.ok || !Object.keys(prevBlends).length || hasNewRun(runs, prevFc.fetchedAt) || hoursBetween(prevFc.fetchedAt) >= fc.refetch_after_hours ||
    resorts.some((r) => !prevBlends[r.id]);

  // 2. Forecasts at every summit and base.
  if (forecastDue) {
    sources.forecast = await runSource(
      'forecast',
      async () => {
        const opts = { pastDays: fc.past_days, forecastDays: fc.forecast_days, batchSize: fc.batch_size };
        const summitPts = resorts.map((r) => ({ key: r.id, ...r.summit }));
        const basePts = resorts.map((r) => ({ key: r.id, ...r.base }));
        const summits = await fetchForecast(summitPts, fc.summit_models, opts);
        const bases = await fetchForecast(basePts, fc.base_models, opts);
        const blendCfg = { primary: fc.primary, fallback: fc.fallback, freezingModel: fc.freezing_level_model };
        const data = {};
        for (const r of resorts) {
          data[r.id] = {
            summit: packBlend(blendPoint(summits[r.id], blendCfg, cfg.snow_split, r.summit.alt)),
            base: packBlend(blendPoint(bases[r.id], { ...blendCfg, freezingModel: null }, cfg.snow_split, r.base.alt)),
          };
        }
        const mf = ['meteofrance_arome_france_hd', 'meteofrance_arome_france0025', 'meteofrance_arpege_europe'].map((d) => runs[d]?.initialisedAt).filter(Boolean).sort().at(-1);
        const points = summitPts.length * fc.summit_models.length + basePts.length * fc.base_models.length;
        return { data, sourceTime: mf || null, meta: { runs, pointModels: points, requests: Math.ceil(summitPts.length / fc.batch_size) + Math.ceil(basePts.length / fc.batch_size) } };
      },
      prevFc ? { ...prevFc, data: prevBlends } : undefined,
    );
  } else {
    console.log('  = forecast unchanged since last run (no new model run)');
    sources.forecast = { ...prevFc, data: prevBlends, reused: true, meta: { ...(prevFc.meta || {}), runs } };
  }

  // 3. Ensemble (forecast confidence), twice a day is enough.
  const prevEns = prevSources.ensemble;
  if (OFFLINE || FORCE || !prevEns?.ok || hoursBetween(prevEns.fetchedAt) >= cfg.ensemble.refetch_after_hours || resorts.some((r) => !prevEnsembles[r.id])) {
    sources.ensemble = await runSource(
      'ensemble',
      async () => {
        const pts = resorts.map((r) => ({ key: r.id, ...r.summit }));
        const raw = await fetchEnsemble(pts, cfg.ensemble.model, { forecastDays: fc.forecast_days });
        const data = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, ensembleDaily(v)]));
        return { data, sourceTime: runs[cfg.ensemble.model]?.initialisedAt ?? null, meta: { points: pts.length } };
      },
      prevEns ? { ...prevEns, data: prevEnsembles } : undefined,
    );
  } else {
    console.log('  = ensemble reused (fetched less than', cfg.ensemble.refetch_after_hours, 'h ago)');
    sources.ensemble = { ...prevEns, data: prevEnsembles, reused: true };
  }

  // 4. Avalanche bulletins for the massifs we need.
  const massifIds = [...new Set(resorts.map((r) => r.massif?.id).filter((x) => x != null))].sort((a, b) => a - b);
  sources.avalanche = await runSource(
    'avalanche',
    async () => {
      const { bulletins, errors } = await fetchBulletins(massifIds, { baseUrl: cfg.avalanche.base_url, key: KEY, pauseMs: cfg.avalanche.pause_between_massifs_ms });
      const newest = bulletins.map((b) => b.writtenAt).filter(Boolean).sort().at(-1);
      return { data: bulletins, sourceTime: newest ?? null, meta: { massifs: massifIds.length, read: bulletins.length, failed: errors } };
    },
    prevSources.avalanche ? { ...prevSources.avalanche, data: Object.values(prev.massifs || {}) } : undefined,
  );
  const massifs = massifsByDate(sources.avalanche.ok ? sources.avalanche.data : [], prev.massifs, today);

  // 5. Resort feeds.
  sources.skiradar = await runSource(
    'skiradar',
    async () => {
      const d = await fetchSkiRadar(cfg.resort_feeds.skiradar_url);
      const keep = new Set(resorts.map((r) => r.feeds?.skiradar).filter(Boolean));
      const byId = Object.fromEntries(Object.entries(d.byId).filter(([k]) => keep.has(k)));
      return { data: { byId }, sourceTime: d.generatedAt, meta: { inFeed: d.count, matched: Object.keys(byId).length } };
    },
    prevSources.skiradar ? { ...prevSources.skiradar, data: prevCache.skiradar } : undefined,
  );
  sources.openpiste = await runSource(
    'openpiste',
    async () => {
      const d = await fetchOpenPiste(cfg.resort_feeds.openpiste_url);
      const keep = new Set(resorts.map((r) => r.feeds?.openpiste).filter(Boolean));
      const bySlug = Object.fromEntries(Object.entries(d.bySlug).filter(([k]) => keep.has(k)));
      // Where SkiRadar has no lift numbers, count lifts from open-piste's per-lift list.
      const srById = sources.skiradar?.data?.byId || {};
      const needDetail = [...new Set(resorts.filter((r) => r.feeds?.openpiste && srById[r.feeds?.skiradar]?.report?.liftsOpen == null).map((r) => r.feeds.openpiste))];
      const details = await fetchOpenPisteDetails(cfg.resort_feeds.openpiste_url, needDetail);
      for (const [slug, det] of Object.entries(details)) if (bySlug[slug]) bySlug[slug] = { ...bySlug[slug], ...det, fromLiftList: true };
      const newest = Object.values(bySlug).map((x) => x.reportedAt).filter(Boolean).sort().at(-1);
      return { data: { bySlug }, sourceTime: newest ?? null, meta: { inFeed: d.count, matched: Object.keys(bySlug).length, liftLists: Object.keys(details).length } };
    },
    prevSources.openpiste ? { ...prevSources.openpiste, data: prevCache.openpiste } : undefined,
  );

  // 6. Holidays: weekly.
  const prevHol = prevSources.holidays;
  if (!OFFLINE && !FORCE && prevHol?.ok && prevCache.holidays && hoursBetween(prevHol.fetchedAt) < cfg.holidays.refetch_after_days * 24) {
    console.log('  = holidays reused');
    sources.holidays = { ...prevHol, data: prevCache.holidays, reused: true };
  } else {
    sources.holidays = await runSource(
      'holidays',
      async () => ({ data: await fetchHolidays({ schoolUrl: cfg.holidays.school_url, publicUrl: cfg.holidays.public_url }) }),
      prevHol ? { ...prevHol, data: prevCache.holidays } : undefined,
    );
  }

  // 7. Combine.
  const blends = sources.forecast.data || {};
  const ensembles = sources.ensemble.data || {};
  const { days, resorts: records } = buildResorts({
    resorts, dates, nowLabel, blends, ensembles, massifs,
    skiradar: sources.skiradar.data, openpiste: sources.openpiste.data, holidays: sources.holidays.data, scoring,
  });

  // 8. Scores, recommendations and best-day notes for every date.
  const generatedAt = new Date().toISOString();
  const { scored, byDate, views } = scoreAll({ generatedAt, nowLabel, days, dates, resorts: records }, scoring);
  for (const r of records) r.scores = scored.find((x) => x.id === r.id).days;

  // 9. Write files.
  const sourceMeta = Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, { ...v, data: undefined }]));
  const latest = {
    generatedAt,
    views,
    recommendations: byDate,
    scoringProfile: scoring.profile,
    staleHours: scoring.stale_hours,
    // The app re-ranks with the same scoring code (favourites, filters), so it needs the settings.
    scoringConfig: scoring,
    today,
    nowLabel,
    dates,
    days,
    sources: sourceMeta,
    avalancheKeyExpires: KEY ? keyExpiry(KEY) : null,
    massifs,
    resorts: records,
    attribution: [
      'Weather: Open-Meteo (CC BY 4.0), Météo-France AROME/ARPEGE, ECMWF, DWD ICON',
      'Avalanche bulletins: Météo-France (Licence Ouverte)',
      'Resort reports: skiradar.fr and open-piste (CC BY 4.0), from Lumiplan bulletins',
      'School calendar: Ministère de l’Éducation nationale (Licence Ouverte)',
      'Map and lift data: © OpenStreetMap contributors (ODbL), OpenSkiData / OpenSkiMap.org',
    ],
  };
  // 10. Phone alerts (never blocks publishing).
  const alertsCfg = await loadYaml('config/alerts.yaml').catch(() => ({ follow: [] }));
  const repo = process.env.GITHUB_REPOSITORY || 'EchoPlayer/ski-dashboard';
  const siteUrl = process.env.SITE_URL || `https://${repo.split('/')[0].toLowerCase()}.github.io/${repo.split('/')[1]}/`;
  const prevAlertState = (await readJson(path.join(PREV, 'alerts-state.json'))) || {};
  const { state: alertState, summary: alertSummary } = OFFLINE
    ? { state: prevAlertState, summary: { configured: false, follow: alertsCfg.follow || [], recent: prevAlertState.log || [], offline: true } }
    : await runAlerts({ latest, state: prevAlertState, cfg: alertsCfg, topic: process.env.NTFY_TOPIC || '', siteUrl, test: process.env.TEST_ALERT === '1' });
  latest.alerts = alertSummary;
  await writeFile(path.join(OUT, 'alerts-state.json'), JSON.stringify(alertState));

  await writeFile(path.join(OUT, 'latest.json'), JSON.stringify(latest));
  await writeFile(
    path.join(OUT, 'cache.json'),
    JSON.stringify({ skiradar: sources.skiradar.data, openpiste: sources.openpiste.data, holidays: sources.holidays.data }),
  );
  for (const r of resorts) {
    const b = blends[r.id];
    await writeFile(path.join(OUT, 'resorts', `${r.id}.json`), JSON.stringify({ id: r.id, summit: b?.summit ?? null, base: b?.base ?? null, ensemble: ensembles[r.id] ?? null }));
  }
  const status = {
    generatedAt: latest.generatedAt,
    avalancheKeyExpires: latest.avalancheKeyExpires,
    sources: Object.fromEntries(Object.entries(sourceMeta).map(([k, v]) => [k, { ok: v.ok, stale: v.stale, reused: v.reused || false, fetchedAt: v.fetchedAt, sourceTime: v.sourceTime, lastSuccessAt: v.lastSuccessAt, error: v.error }])),
  };
  await writeFile(path.join(OUT, 'status.json'), JSON.stringify(status, null, 2));
  await writeReport(latest, path.join(OUT, 'report.md'));

  // Open-Meteo counts its free limit per IP and GitHub runners share IPs; some runners
  // are refused or can't connect at all. If the forecast failed here, ask the workflow
  // to start again: a new run usually gets another runner and IP.
  const blocked = ['forecast', 'ensemble'].filter((k) => !sources[k].ok && !sources[k].reused);
  if (blocked.length && !OFFLINE) await writeFile(path.join(OUT, '..', 'retry.txt'), `Open-Meteo failed on this runner (${blocked.join(', ')}): ${sources[blocked[0]].error?.slice(0, 120)}\n`);

  const failed = Object.entries(sources).filter(([, v]) => !v.ok && !v.reused).map(([k]) => k);
  console.log(`Done in ${Math.round((Date.now() - started) / 1000)} s. ${failed.length ? 'Failed (kept last good value): ' + failed.join(', ') : 'All sources OK.'}`);
  // Fail the job only if nothing at all could be fetched or reused.
  if (!records.some((r) => r.days[0]?.summit)) {
    console.error('No forecast data at all: not publishing.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(KEY ? String(err?.stack || err).split(KEY).join('***') : err);
  process.exit(1);
});
