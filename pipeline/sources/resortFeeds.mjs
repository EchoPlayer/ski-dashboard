// Resort-reported data: open lifts and pistes, snow depth reported by the resort.
// Both feeds come from Lumiplan bulletins, collected independently:
// - SkiRadar (https://skiradar.fr): reuse with credit "skiradar.fr" + link to the resort page
// - open-piste (https://open-piste.raed.workers.dev): CC BY 4.0

import { getJson } from '../lib/http.mjs';

/** SkiRadar: one request for every French resort. Returns { byId, generatedAt }. */
export async function fetchSkiRadar(url) {
  const j = await getJson(url, { timeoutMs: 90_000 });
  if (!Array.isArray(j.stations)) throw new Error('SkiRadar reply has no "stations" list');
  const byId = {};
  for (const s of j.stations) {
    const n = s.neige;
    byId[s.id] = {
      name: s.name,
      url: s.url,
      report: n
        ? {
            status: n.statut ?? null, // "ouvert", "partiel", "ferme"…
            liftsOpen: n.remonteesOuvertes ?? null,
            liftsTotal: n.remonteesTotal ?? null,
            pistesOpen: n.pistesOuvertes ?? null,
            pistesTotal: n.pistesTotal ?? null,
            snowBottomCm: n.basCm ?? null,
            snowTopCm: n.hautCm ?? null,
            lastSnowfall: n.derniereChute ?? null,
            reportedAt: n.releveLe ?? null,
            publisher: n.editeur ?? null,
            sourceUrl: n.sourceUrl ?? null,
          }
        : null,
    };
  }
  return { byId, generatedAt: j.generatedAt ?? null, count: j.stations.length };
}

/** open-piste: list of resorts with current counts. Returns { bySlug }. */
export async function fetchOpenPiste(baseUrl) {
  const list = await getJson(`${baseUrl}/resorts`, { timeoutMs: 60_000 });
  if (!Array.isArray(list)) throw new Error('open-piste /resorts did not return a list');
  const bySlug = {};
  for (const r of list) {
    bySlug[r.slug] = {
      name: r.name,
      liftsOpen: r.lifts_open ?? null,
      liftsTotal: r.lifts_total ?? null,
      pistesOpen: r.pistes_open ?? null,
      pistesTotal: r.pistes_total ?? null,
      snowBottomCm: r.base_snow_depth_cm ?? null,
      snowTopCm: r.summit_snow_depth_cm ?? null,
      avalancheRisk: r.avalanche_risk ?? null,
      reportedAt: r.updated_at ?? null,
      isOpen: r.is_open ?? null,
      inSeason: r.in_season ?? null,
      seasonOpen: r.season_open ?? null,
      seasonClose: r.season_close ?? null,
    };
  }
  return { bySlug, count: list.length };
}

/**
 * open-piste per-resort detail, used only where SkiRadar has no lift numbers.
 * Its first scrape is at 06:00, before lifts open, so lifts "scheduled" to open
 * today are counted as operating.
 */
export async function fetchOpenPisteDetails(baseUrl, slugs) {
  const out = {};
  for (const slug of slugs) {
    try {
      const r = await getJson(`${baseUrl}/resorts/${encodeURIComponent(slug)}`, { retries: 1, timeoutMs: 30_000 });
      const lifts = Array.isArray(r.lifts) ? r.lifts : [];
      const pistes = Array.isArray(r.pistes) ? r.pistes.filter((p) => p.activity_type !== 'other') : [];
      const operating = (x) => x.status === 'open' || x.status === 'scheduled';
      if (lifts.length) {
        out[slug] = {
          liftsOpen: lifts.filter(operating).length,
          liftsTotal: lifts.length,
          pistesOpen: pistes.length ? pistes.filter(operating).length : null,
          pistesTotal: pistes.length || null,
          reportedAt: r.lifts_updated_at || r.weather_updated_at || null,
        };
      }
    } catch {
      /* keep the list values */
    }
    await new Promise((res) => setTimeout(res, 300));
  }
  return out;
}
