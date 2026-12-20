<script>
  // Everything about one resort: score for each day, forecast charts, the avalanche
  // bulletin, snow and lift reports with their ages, and links.
  import ScoreBar from './ScoreBar.svelte';
  import RiskChip from './RiskChip.svelte';
  import BestDayNote from './BestDayNote.svelte';
  import LineChart from './LineChart.svelte';
  import ColumnChart from './ColumnChart.svelte';
  import { FACTORS, ago, staleness, dayShort, dayLong, drive, cm, clock, RISK_NAMES } from '../lib/format.js';
  import { bestDayFor, firstUsable, parisToday } from '../lib/rank.js';
  import { prefs, toggleFavourite } from '../lib/prefs.svelte.js';

  let { data, id, date = null, now } = $props();

  const resort = $derived(data.resorts.find((r) => r.id === id));
  const start = $derived(firstUsable(data, new Date(now)));
  let chosen = $state(null);
  const dayIdx = $derived.by(() => {
    const want = chosen ?? (date ? data.dates.indexOf(date) : -1);
    return want >= start ? want : Math.min(start, data.dates.length - 1);
  });
  const s = $derived(resort?.scores[dayIdx]);
  const day = $derived(resort?.days[dayIdx]);
  const today = $derived(parisToday(new Date(now)));
  const best = $derived(resort ? bestDayFor(data, dayIdx, [resort.id], new Date(now)) : null);
  const fav = $derived(prefs.favourites.includes(id));
  const bulletin = $derived(resort?.massif ? data.massifs?.[resort.massif.id] : null);
  const lim = $derived(data.staleHours || {});

  // Hourly series for the charts (published by the data job, one file per resort).
  let hourly = $state(null);
  let hourlyError = $state(null);
  $effect(() => {
    const rid = id;
    hourly = null;
    hourlyError = null;
    fetch(`./data/resorts/${encodeURIComponent(rid)}.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => { if (rid === id) hourly = j; })
      .catch((e) => (hourlyError = e.message));
  });

  const nowLabel = $derived.by(() => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
  });
  const win = $derived.by(() => {
    if (!hourly?.summit) return null;
    const t = hourly.summit.series.time;
    const from = t.findIndex((x) => x >= `${data.dates[0].slice(0, 10)}T00:00`) - 48;
    const i0 = Math.max(0, from);
    const sl = (a) => (a ? a.slice(i0) : []);
    const S = hourly.summit.series;
    const B = hourly.base?.series;
    const f = data.scoringConfig?.wind?.free_air_gust_factor ?? 1.3;
    return {
      time: sl(t),
      tSummit: sl(S.temp),
      tBase: sl(B?.temp),
      fl: sl(S.freezingLevel),
      wind: sl(S.gust).map((g, k) => {
        const fw = sl(S.freeWind)[k];
        return g == null && fw == null ? null : Math.round(Math.max(g ?? 0, (fw ?? 0) * f));
      }),
    };
  });

  // Daily snow: last 5 days from the hourly data, then the forecast days.
  const snowDays = $derived.by(() => {
    if (!resort) return [];
    const items = [];
    if (hourly?.summit) {
      const S = hourly.summit.series;
      const byDate = {};
      S.time.forEach((t, k) => {
        const d = t.slice(0, 10);
        if (d < data.dates[0]) byDate[d] = (byDate[d] ?? 0) + (S.snow[k] ?? 0);
      });
      for (const d of Object.keys(byDate).sort().slice(-5)) items.push({ key: d, label: dayShort(d), value: Math.round(byDate[d]), forecast: false });
    }
    resort.days.forEach((d, i) => {
      if (!d.summit) return;
      items.push({ key: d.date, label: dayShort(d.date), value: Math.round(d.summit.snowCm ?? 0), low: i > 0 ? d.ensemble?.snowP10 ?? null : null, high: i > 0 ? d.ensemble?.snowP90 ?? null : null, forecast: i > 0 });
    });
    return items;
  });
  const sunDays = $derived(resort ? resort.days.map((d) => ({ key: d.date, label: dayShort(d.date), value: d.summit?.sunHours ?? 0 })) : []);
  let tableOpen = $state(false);
  const SOURCE_NAMES = { resort: 'resort report', 'avalanche-bulletin': 'Météo-France bulletin', model: 'weather model' };
  const breakdown = $derived(s ? FACTORS.map((f) => ({ ...f, c: s.components[f.key] })) : []);
  const fc = $derived(data.sources.forecast);
  const scoreDays = $derived(resort ? resort.scores.map((sc, i) => ({ sc, i, date: data.dates[i] })).filter((x) => x.i >= start) : []);
</script>

{#if !resort}
  <section class="page"><h1 class="narrow">Resort not found</h1><p><a href="#/">Back to all resorts</a></p></section>
{:else}
  <article class="page">
    <a class="back" href="#/">All resorts</a>
    <header class="head">
      <div>
        <h1 class="narrow">{resort.name}</h1>
        <p class="muted">
          {resort.area && resort.area !== resort.massif?.name ? `${resort.area}, ` : ''}{resort.massif?.name} massif. {resort.baseAlt}–{resort.summitAlt} m. {drive(resort.drive?.minutes)} from Annecy.
          {#if resort.includes?.length}Includes {resort.includes.join(', ')}.{/if}
        </p>
      </div>
      <button type="button" class={['fav', { on: fav }]} aria-pressed={fav} onclick={() => toggleFavourite(id)}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" /></svg>
        {fav ? 'Favourite' : 'Add to favourites'}
      </button>
    </header>

    <div class="days" role="group" aria-label="Day">
      {#each scoreDays as d (d.date)}
        <button type="button" aria-pressed={d.i === dayIdx} onclick={() => (chosen = d.i)}>
          <span class="wd">{dayShort(d.date)}</span>
          <b class="narrow">{d.sc.score ?? '–'}</b>
        </button>
      {/each}
    </div>

    <BestDayNote {best} {today} single onGo={(dt) => (chosen = data.dates.indexOf(dt))} />

    <section class="score">
      <p class="when">{dayLong(data.dates[dayIdx])}</p>
      {#if s.closed}<p class="closed">Closed: {s.closed}. Conditions score {s.conditions}.</p>{/if}
      <div class="big"><span class="num narrow">{s.score ?? s.conditions}</span><span class="muted">out of 100</span></div>
      <ScoreBar components={s.components} height={16} legend />
      {#if s.reasons.length}<ul class="reasons">{#each s.reasons.slice(0, 3) as r}<li>{r}</li>{/each}</ul>{/if}
      <table class="breakdown">
        <tbody>
          {#each breakdown as { key, name, c } (key)}
            <tr><th scope="row">{name}</th><td class="pts">{c?.points != null ? Math.round(c.points) : '–'}<span class="muted">/{c?.weight}</span></td><td class="muted">{c?.label}</td></tr>
          {/each}
        </tbody>
      </table>
      {#each s.warnings as w}<p class={['warn', { alert: w.kind === 'avalanche' }]}>{w.text}</p>{/each}
      <p class="muted small">Forecast confidence {s.confidence.level}{s.confidence.reasons.length ? `: ${s.confidence.reasons.join(', ')}` : ''}.</p>
    </section>

    <section class="charts">
      <h2>Forecast</h2>
      {#if hourlyError}<p class="stale-red">The hourly forecast could not be loaded ({hourlyError}).</p>{/if}
      <ColumnChart
        title="Snowfall per day at the summit ({resort.summitAlt} m), cm"
        items={snowDays}
        unit="cm"
        labelFrom={3}
        caption="Whiskers: likely range (10th to 90th percentile of the ECMWF ensemble). Past days: model estimate."
      />
      {#if win}
        <LineChart
          title="Temperature, °C"
          times={win.time}
          {nowLabel}
          unit="°C"
          series={[
            { key: 'summit', name: `Summit ${resort.summitAlt} m`, color: 'var(--chart-1)', values: win.tSummit },
            { key: 'base', name: `Base ${resort.baseAlt} m`, color: 'var(--chart-2)', values: win.tBase },
          ]}
          refs={[{ value: 0, label: '0 °C' }]}
        />
        <LineChart
          title="Freezing level, m (rain below this height)"
          times={win.time}
          {nowLabel}
          unit="m"
          series={[{ key: 'fl', name: 'Freezing level', color: 'var(--chart-1)', values: win.fl }]}
          refs={[{ value: resort.summitAlt, label: `summit ${resort.summitAlt} m` }, { value: resort.baseAlt, label: `base ${resort.baseAlt} m` }]}
        />
        <LineChart
          title="Strongest gusts at the summit, km/h"
          times={win.time}
          {nowLabel}
          unit="km/h"
          series={[{ key: 'wind', name: 'Gusts', color: 'var(--chart-1)', values: win.wind }]}
          refs={[{ value: data.scoringConfig?.open_terrain?.wind_closure_gust_kmh ?? 70, label: 'top lifts may close' }]}
        />
      {/if}
      <ColumnChart title="Sunshine between 09:00 and 16:00, hours" items={sunDays} unit="h" labelFrom={99} digits={1} />

      <button type="button" class="tablebtn" aria-expanded={tableOpen} onclick={() => (tableOpen = !tableOpen)}>{tableOpen ? 'Hide' : 'Show'} the numbers as a table</button>
      {#if tableOpen}
        <div class="scroll">
          <table class="data">
            <thead><tr><th>Day</th><th>Score</th><th>Snow top cm</th><th>Likely</th><th>Snow base cm</th><th>Rain base mm</th><th>°C top</th><th>0 °C at m</th><th>Gusts km/h</th><th>Sun h</th><th>Risk</th></tr></thead>
            <tbody>
              {#each resort.days as d, i (d.date)}
                <tr>
                  <th scope="row">{dayShort(d.date)}</th>
                  <td>{resort.scores[i].score ?? '–'}</td>
                  <td>{cm(d.summit?.snowCm)}</td>
                  <td>{d.ensemble?.snowP90 != null && i > 0 ? `${cm(d.ensemble.snowP10)}–${cm(d.ensemble.snowP90)}` : '–'}</td>
                  <td>{cm(d.base?.snowCm)}</td>
                  <td>{d.base?.rainMm ?? '–'}</td>
                  <td>{d.summit ? `${Math.round(d.summit.tempMin)} / ${Math.round(d.summit.tempMax)}` : '–'}</td>
                  <td>{d.summit?.freezingLevelM ?? '–'}</td>
                  <td>{resort.scores[i].components.wind?.value ?? '–'}</td>
                  <td>{d.summit?.sunHours ?? '–'}</td>
                  <td>{resort.scores[i].components.avalanche?.value ?? '–'}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    {#if bulletin}
      <section class="aval">
        <h2>Avalanche bulletin, {bulletin.massif}</h2>
        <p class="muted small stale-{staleness(bulletin.writtenAt, lim.avalanche)}">Météo-France, written {ago(bulletin.writtenAt)}{bulletin.stale ? ' (latest download failed)' : ''}. It covers terrain away from marked, open pistes.</p>
        <div class="levels">
          {#each Object.entries(bulletin.byDate || {}).sort() as [d, r] (d)}
            <div>
              <span class="muted">{dayShort(d)}</span>
              <RiskChip level={r.kind === 'bulletin' && r.high != null && r.splitAltitude ? r.high : r.max} size="large" />
              <span class="small">{r.splitAltitude && r.low != null ? `${r.low} below, ${r.high} above ${r.splitAltitude} m` : `${RISK_NAMES[r.max] ?? ''}${r.kind === 'bulletin-j2' ? ' (outlook)' : ''}`}</span>
            </div>
          {/each}
        </div>
        {#if bulletin.slopes?.length}<p class="small">Most exposed slopes: {bulletin.slopes.join(', ')}.</p>{/if}
        {#if bulletin.stabilityTitle}<p class="fr"><b>{bulletin.stabilityTitle}</b></p>{/if}
        {#if bulletin.summary}<p class="fr">{bulletin.summary}</p>{/if}
        {#if bulletin.riskJ2?.comment}<p class="fr">{bulletin.riskJ2.comment}</p>{/if}
        <p class="muted small">Bulletin text in French, as published.</p>
      </section>
    {/if}

    <section class="facts">
      <h2>Snow and lifts</h2>
      <dl>
        <div><dt>Snow depth, top / bottom</dt><dd>{cm(resort.snowDepth?.top?.cm)} / {cm(resort.snowDepth?.bottom?.cm)} cm <span class="muted small">{SOURCE_NAMES[resort.snowDepth?.top?.source] ?? ''}{resort.snowDepth?.top?.at ? `, ${ago(resort.snowDepth.top.at)}` : ''}</span></dd></div>
        {#if resort.snowDepth?.bulletin?.top}<div><dt>Météo-France estimate</dt><dd>{resort.snowDepth.bulletin.top.cm} cm at {resort.snowDepth.bulletin.top.atAltitude} m, {cm(resort.snowDepth.bulletin.bottom?.cm)} cm at {resort.baseAlt} m</dd></div>{/if}
        <div><dt>Fresh snow at the summit</dt><dd>{cm(resort.recent.summit?.last24hCm)} cm in 24 h, {cm(resort.recent.summit?.last48hCm)} cm in 48 h, {cm(resort.recent.summit?.last7dCm)} cm in 7 days</dd></div>
        <div><dt>Lifts open</dt><dd class="stale-{staleness(resort.report.reportedAt, lim.lifts)}">{resort.report.liftsOpen != null ? `${resort.report.liftsOpen} of ${resort.report.liftsTotal}, reported ${ago(resort.report.reportedAt)}` : 'not published by the resort'}{resort.feedNote ? ` (${resort.feedNote})` : ''}</dd></div>
        {#if resort.report.pistesOpen != null}<div><dt>Pistes open</dt><dd>{resort.report.pistesOpen} of {resort.report.pistesTotal}</dd></div>{/if}
        <div><dt>Forecast</dt><dd class="stale-{staleness(fc.fetchedAt, lim.forecast)}">model run {fc.sourceTime ? `${dayShort(fc.sourceTime.slice(0, 10))} ${clock(fc.sourceTime)}` : '?'}, downloaded {ago(fc.fetchedAt)}</dd></div>
      </dl>
    </section>

    <section class="links">
      <h2>Webcams and reports</h2>
      <ul>
        {#if resort.links?.skiradar}<li><a href={resort.links.skiradar} target="_blank" rel="noopener">Webcams, piste map and details on skiradar.fr</a></li>{/if}
        {#if resort.links?.snow_report}<li><a href={resort.links.snow_report} target="_blank" rel="noopener">Resort snow report</a></li>{/if}
        {#if resort.links?.official && resort.links.official !== resort.links.snow_report}<li><a href={resort.links.official} target="_blank" rel="noopener">Official site</a></li>{/if}
      </ul>
    </section>
  </article>
{/if}

<style>
  .page {
    padding: 0.8rem var(--gap) 2rem;
    max-width: 52rem;
    margin: 0 auto;
  }
  .back {
    display: inline-flex;
    align-items: center;
    min-height: var(--tap);
    font-weight: 600;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    align-items: flex-start;
  }
  h1 {
    font-size: clamp(2.4rem, 11vw, 3.8rem);
    line-height: 0.95;
    font-weight: 800;
  }
  .head p {
    margin-top: 0.4rem;
    font-size: 0.9rem;
  }
  h2 {
    font-size: 1.15rem;
    margin: 1.6rem 0 0.6rem;
  }
  .fav {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: var(--tap);
    padding: 0 0.8rem;
    background: none;
    border: 1px solid var(--hairline);
    border-radius: 2px;
    font-weight: 600;
    cursor: pointer;
  }
  .fav path {
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.6;
  }
  .fav.on path {
    fill: var(--snow);
    stroke: var(--snow);
  }
  .days {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(3rem, 1fr);
    gap: 2px;
    margin: 1rem 0 0;
    overflow-x: auto;
  }
  .days button {
    display: grid;
    justify-items: center;
    min-height: var(--tap);
    padding: 0.3rem 0;
    background: none;
    border: 1px solid transparent;
    border-radius: 2px;
    cursor: pointer;
  }
  .days button[aria-pressed='true'] {
    border-color: var(--snow);
    background: var(--glacier);
  }
  .days .wd {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .days b {
    font-size: 1.3rem;
  }
  .score {
    margin-top: 0.8rem;
  }
  .when {
    font-weight: 600;
  }
  .big {
    display: flex;
    align-items: baseline;
    gap: 0.45rem;
    margin: 0.3rem 0 0.4rem;
  }
  .num {
    font-size: 3rem;
    font-weight: 800;
    color: var(--snow);
    line-height: 1;
  }
  .closed {
    color: var(--red);
    font-weight: 600;
  }
  .reasons {
    margin: 0.8rem 0 0;
    padding-left: 1.1rem;
    font-weight: 550;
  }
  .breakdown {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
    margin-top: 0.8rem;
  }
  .breakdown th,
  .breakdown td {
    text-align: left;
    vertical-align: top;
    padding: 0.3rem 0.6rem 0.3rem 0;
    border-top: 1px solid var(--hairline);
  }
  .breakdown th {
    white-space: nowrap;
  }
  .pts {
    font-weight: 700;
    white-space: nowrap;
  }
  .warn {
    margin-top: 0.4rem;
    font-size: 0.85rem;
  }
  .warn.alert {
    color: var(--red);
    font-weight: 700;
  }
  .small {
    font-size: 0.82rem;
  }
  .charts {
    display: grid;
    gap: 1.4rem;
  }
  .charts h2 {
    margin-bottom: 0;
  }
  .tablebtn {
    justify-self: start;
    min-height: var(--tap);
    background: none;
    border: 0;
    color: var(--snow);
    font-weight: 700;
    padding: 0;
    cursor: pointer;
  }
  .scroll {
    overflow-x: auto;
  }
  .data {
    border-collapse: collapse;
    font-size: 0.8rem;
  }
  .data th,
  .data td {
    padding: 0.3rem 0.5rem 0.3rem 0;
    border-top: 1px solid var(--hairline);
    white-space: nowrap;
    text-align: left;
  }
  .data thead th {
    color: var(--muted);
    border-top: 0;
    font-weight: 600;
  }
  .levels {
    display: flex;
    flex-wrap: wrap;
    gap: 0.8rem 1.5rem;
    margin: 0.6rem 0;
  }
  .levels div {
    display: grid;
    gap: 0.2rem;
    justify-items: start;
  }
  .fr {
    margin-top: 0.5rem;
    font-size: 0.9rem;
    white-space: pre-line;
    max-width: 70ch;
  }
  .facts dl {
    margin: 0;
  }
  .facts div {
    padding: 0.35rem 0;
    border-top: 1px solid var(--hairline);
  }
  .facts dt {
    font-size: 0.78rem;
    color: var(--muted);
  }
  .facts dd {
    margin: 0;
  }
  .links ul {
    padding-left: 1.1rem;
    margin: 0;
  }
  .links li {
    min-height: var(--tap);
    display: list-item;
    padding: 0.5rem 0;
  }
  .links a {
    font-weight: 600;
  }
</style>
