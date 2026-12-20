// Human-readable check of a run: source health and a sample of resorts.
// Written to report.md on the data branch and to the GitHub job summary.

import { writeFile } from 'node:fs/promises';

const SAMPLE = [
  'semnoz', 'la-clusaz', 'le-grand-bornand', 'flaine', 'avoriaz', 'chamonix-grands-montets',
  'megeve', 'les-arcs', 'tignes', 'val-thorens', 'alpe-d-huez', 'les-deux-alpes', 'la-grave', 'serre-chevalier',
];

const ago = (iso) => {
  if (!iso) return '–';
  const h = (Date.now() - new Date(iso)) / 3_600_000;
  return h < 1 ? `${Math.round(h * 60)} min ago` : h < 48 ? `${h.toFixed(1)} h ago` : `${Math.round(h / 24)} days ago`;
};
const n = (x, unit = '') => (x == null ? '–' : `${x}${unit}`);
const paris = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/Paris', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');

export async function writeReport(latest, file) {
  const L = [];
  L.push(`# Data run ${paris(latest.generatedAt)} (Paris)`, '');
  L.push('## Sources', '', '| Source | State | Fetched | Data time | Notes |', '|---|---|---|---|---|');
  for (const [k, s] of Object.entries(latest.sources)) {
    const state = s.reused ? 'reused (unchanged)' : s.ok ? 'OK' : s.stale && s.lastSuccessAt ? 'FAILED, last good value kept' : 'FAILED, no data';
    let note = s.error ? s.error.slice(0, 120) : '';
    if (k === 'forecast' && s.meta?.pointModels) note = `${s.meta.pointModels} point×model series in ${s.meta.requests} requests`;
    if (k === 'avalanche' && s.meta) note = `${s.meta.read}/${s.meta.massifs} massifs${s.meta.failed?.length ? `, failed: ${s.meta.failed.map((f) => f.id).join(', ')}` : ''}`;
    if ((k === 'skiradar' || k === 'openpiste') && s.meta) note = `${s.meta.matched} of our resorts found`;
    L.push(`| ${k} | ${state} | ${ago(s.fetchedAt)} | ${paris(s.sourceTime)} | ${note.replace(/\|/g, '/')} |`);
  }
  if (latest.avalancheKeyExpires) L.push('', `Météo-France key valid until ${latest.avalancheKeyExpires.slice(0, 10)}.`);

  const byId = Object.fromEntries(latest.resorts.map((r) => [r.id, r]));
  let sample = SAMPLE.filter((id) => byId[id]).map((id) => byId[id]);
  if (sample.length < 10) {
    const more = [...latest.resorts].sort((a, b) => (b.recent.summit?.last24hCm ?? 0) - (a.recent.summit?.last24hCm ?? 0));
    for (const r of more) if (sample.length < 12 && !sample.includes(r)) sample.push(r);
  }

  L.push('', '## Resorts now', '', '| Resort | Massif | Lifts open (SkiRadar / open-piste) | Snow top / bottom (source) | Bulletin depth at summit | Fresh snow summit 24h / 48h / 7d | Bulletin 24h at ref. alt. | Reported |', '|---|---|---|---|---|---|---|---|');
  for (const r of sample) {
    const cc = r.report.crossCheck;
    const lifts = `${n(cc.skiradar?.liftsOpen)}/${n(cc.skiradar?.liftsTotal)} · ${n(cc.openpiste?.liftsOpen)}/${n(cc.openpiste?.liftsTotal)}${cc.liftsAgree === false ? ' ⚠' : ''}`;
    const d = r.snowDepth;
    const depth = `${n(d.top.cm, ' cm')} / ${n(d.bottom.cm, ' cm')} (${d.top.source ?? '–'})${d.disagreement ? ' ⚠' : ''}`;
    const bt = d.bulletin.top ? `${d.bulletin.top.cm} cm @${d.bulletin.top.atAltitude} m` : '–';
    const rs = r.recent.summit;
    const bull = r.recent.bulletin?.days?.filter((x) => !x.forecast).slice(-2).map((x) => `${x.minCm}–${x.maxCm}`).join(', ');
    L.push(`| ${r.name} (${r.summitAlt} m) | ${r.massif?.name ?? '–'} | ${lifts} | ${depth} | ${bt} | ${n(rs?.last24hCm)} / ${n(rs?.last48hCm)} / ${n(rs?.last7dCm)} cm | ${bull ? `${bull} cm @${r.recent.bulletin.altitude} m` : '–'} | ${ago(r.report.reportedAt)} |`);
  }

  L.push('', '## Forecast at the summit (next 4 days)', '', '| Resort | ' + latest.dates.slice(0, 4).map((d) => d.slice(5)).join(' | ') + ' |', '|---|' + '---|'.repeat(4));
  for (const r of sample) {
    const cells = r.days.slice(0, 4).map((d) => {
      const s = d.summit;
      if (!s) return '–';
      const ens = d.ensemble?.snowP90 != null ? ` (${d.ensemble.snowP10}–${d.ensemble.snowP90})` : '';
      const av = d.avalanche?.level != null ? ` · risk ${d.avalanche.level}${d.avalanche.source === 'bulletin-j2' ? '*' : d.avalanche.source === 'resort' ? 'ʳ' : ''}` : '';
      return `${n(s.snowCm)} cm${ens} · ${n(s.tempMin)}/${n(s.tempMax)}° · gust ${n(s.gustMaxKmh)} / free-air ${n(s.freeWindMaxKmh)} km/h · ${n(s.sunHours)} h sun${av}`;
    });
    L.push(`| ${r.name} | ${cells.join(' | ')} |`);
  }
  L.push('', 'Snow in cm at the summit (ensemble 10th–90th percentile). Risk* = bulletin maximum for the day after tomorrow; riskʳ = level posted by the resort.');

  // Stage 2: recommendations.
  if (latest.recommendations) {
    const name = (id) => byId[id]?.name ?? id;
    const dn = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
    L.push('', '## Where to ski', '');
    for (const date of latest.dates) {
      const rec = latest.recommendations[date];
      if (!rec?.pick) continue;
      const crowd = rec.crowd?.points ? ` · crowds −${rec.crowd.points} (${rec.crowd.reasons.join(', ')})` : '';
      L.push(`**${dn(date)}**: ${rec.pick.name} ${rec.pick.score}/100 (${rec.pick.reasons.join(', ') || 'no stand-out reason'}; confidence ${rec.pick.confidence})${crowd}`);
      if (rec.alternatives.length) L.push(`  also: ${rec.alternatives.map((a) => `${a.name} ${a.score}`).join(', ')}`);
      if (rec.bestDay?.better) L.push(`  → ${rec.bestDay.better.note}`);
      else if (rec.bestDay?.maybe) L.push(`  → ${rec.bestDay.maybe.note}`);
      if (!rec.bestDay?.better && !rec.bestDay?.maybe && rec.bestDay?.compared?.length) L.push(`  best-day check: ${dn(date).split(' ')[0]} ${rec.bestDay.value} vs ${rec.bestDay.compared.map((c) => `${dn(c.date).split(' ')[0]} ${c.value}`).join(', ')}: no clearly better day`);
      L.push('');
    }
    const t = latest.views?.tomorrow;
    if (t) {
      const i = latest.dates.indexOf(t);
      L.push(`## Tomorrow (${dn(t)}): top 12 with score breakdown (points per factor)`, '', '| # | Resort | Score | Fresh snow | Wind | Visibility | Avalanche | Depth | Open | Quality | Inputs |', '|---|---|---|---|---|---|---|---|---|---|---|');
      latest.recommendations[t].ranking.slice(0, 12).forEach((x, k) => {
        const r = byId[x.id];
        const c = r.scores[i].components;
        const p = (n) => (c[n].points == null ? '–' : c[n].points);
        L.push(`| ${k + 1} | ${r.name} | **${x.score}** | ${p('fresh_snow')} | ${p('wind')} | ${p('visibility')} | ${p('avalanche')} | ${p('snow_depth')} | ${p('open_terrain')} | ${p('snow_quality')} | ${c.fresh_snow.value} cm counted; gusts ${c.wind.value} km/h (${c.wind.label.split('(')[1]?.replace(')', '') ?? ''}); ${r.days[i].summit?.sunHours} h sun; risk ${c.avalanche.value}; ${c.snow_depth.value} cm; ${c.open_terrain.value ?? '?'}% open |`);
      });
      const w = Object.values(latest.recommendations[t].ranking.length ? byId[latest.recommendations[t].ranking[0].id].scores[i].components : {}).map((c) => c.weight);
      L.push('', `Maximum points per factor: ${['fresh snow', 'wind', 'visibility', 'avalanche', 'depth', 'open', 'quality'].map((n, k) => `${n} ${w[k]}`).join(', ')}.`);
    }
  }

  // Wind cross-check: forecaster's wind at 2000/2500 m vs model, tomorrow midday.
  L.push('', '## Wind check (tomorrow 12:00): avalanche bulletin forecaster vs model', '', '| Massif | Bulletin wind (km/h) at 2000 / 2500 m | Model gust 10 m / free-air at a summit in that massif |', '|---|---|---|');
  const tomorrow = latest.dates[1];
  for (const m of Object.values(latest.massifs || {})) {
    const step = m.weather?.steps?.find((s) => String(s.time).startsWith(`${tomorrow}T12`));
    const r = latest.resorts.find((x) => x.massif?.id === m.id && x.days[1]?.summit);
    if (!step || !r) continue;
    L.push(`| ${m.massif} | ${step.windKmh.join(' / ')} | ${r.name}: ${n(r.days[1].summit.gustMaxKmh)} / ${n(r.days[1].summit.freeWindMaxKmh)} (max 09–16) |`);
  }
  await writeFile(file, L.join('\n') + '\n');
}
