<script>
  // One resort in the ranking. Tap to open everything behind its score.
  import ScoreBar from './ScoreBar.svelte';
  import RiskChip from './RiskChip.svelte';
  import { FACTORS, ago, staleness, dayShort, cm, drive, clock } from '../lib/format.js';

  let { resort, dayIdx, rank = null, data, open = false, onToggle, fav = false, onFav, dayTag = null } = $props();

  const s = $derived(resort.scores[dayIdx]);
  const day = $derived(resort.days[dayIdx]);
  const rep = $derived(resort.report);
  const lim = $derived(data.staleHours || {});
  const liftsAge = $derived(staleness(rep.reportedAt, lim.lifts));
  const depthAge = $derived(staleness(resort.snowDepth?.top?.at, resort.snowDepth?.top?.source === 'resort' ? lim.resort_snow : lim.avalanche));
  const fcSource = $derived(data.sources.forecast);
  const bulletin = $derived(resort.massif ? data.massifs?.[resort.massif.id] : null);
  const breakdown = $derived(FACTORS.map((f) => ({ ...f, c: s.components[f.key] })));
  const lastBulletin = $derived(resort.recent.bulletin?.days?.filter((d) => !d.forecast).at(-1) ?? null);
  const outlook = $derived(resort.days.map((d, i) => ({ d, sc: resort.scores[i], i })));
  const SOURCE_NAMES = { resort: 'resort report', 'avalanche-bulletin': 'Météo-France bulletin', model: 'weather model' };
  const FEED_NAMES = { skiradar: 'SkiRadar', openpiste: 'open-piste' };
</script>

<li class={['row', { open }]} id="resort-{resort.id}">
  <button
    type="button"
    class={['fav', { on: fav }]}
    aria-pressed={fav}
    aria-label={fav ? `Remove ${resort.name} from favourites` : `Add ${resort.name} to favourites`}
    onclick={onFav}
  >
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" /></svg>
  </button>
  <button type="button" class="head" aria-expanded={open} onclick={onToggle}>
    <span class="rank">{rank ?? ''}</span>
    <span class="title">
      <span class="name narrow">{resort.name}{#if dayTag}<span class="daytag">{dayTag}</span>{/if}</span>
      <span class="sub muted">{resort.massif?.name}, {resort.summitAlt} m{#if s.closed} <span class="closed">closed: {s.closed}</span>{/if}</span>
    </span>
    <span class="score">
      {#if s.score != null}
        <span class="num narrow">{s.score}</span>
        <ScoreBar components={s.components} height={6} />
      {:else}
        <span class="muted">–</span>
      {/if}
    </span>
    <span class="figs">
      <span><span class="v"><b class="narrow">{cm(day.summit?.windows?.overnight)}</b> cm</span><small>overnight</small></span>
      <span><span class="v"><b class="narrow">{day.summit?.sunHours ?? '–'}</b> h</span><small>sun</small></span>
      <span><span class="v"><b class="narrow">{s.components.wind?.value ?? '–'}</b></span><small>gusts km/h</small></span>
      <span><span class="v"><RiskChip level={s.components.avalanche?.value} estimated={s.components.avalanche?.label?.includes('estimated')} /></span><small>avalanche</small></span>
      <span class="stale-{liftsAge}">
        <span class="v">{#if rep.liftsOpen != null}<b class="narrow">{rep.liftsOpen}</b>/{rep.liftsTotal}{:else}–{/if}</span><small>lifts</small>
      </span>
    </span>
  </button>

  {#if open}
    <div class="details">
      <section>
        <h3>How the score of {s.score ?? s.conditions} is made</h3>
        <table class="breakdown">
          <tbody>
            {#each breakdown as { key, name, c } (key)}
              <tr>
                <th scope="row">{name}</th>
                <td class="pts">{c?.points != null ? Math.round(c.points) : '–'}<span class="muted">/{c?.weight}</span></td>
                <td class="lbl">{c?.label}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        {#if s.crowd?.points}<p class="note muted">When comparing days, {s.crowd.points} points come off for crowds: {s.crowd.reasons.join(', ')}.</p>{/if}
        {#each s.warnings as w}<p class={['note', { alert: w.kind === 'avalanche' }]}>{w.text}</p>{/each}
      </section>

      <section>
        <h3>Snow</h3>
        <dl class="facts">
          <div>
            <dt>Depth, top / bottom</dt>
            <dd>
              {cm(resort.snowDepth?.top?.cm)} / {cm(resort.snowDepth?.bottom?.cm)} cm
              <span class="src stale-{depthAge}">{SOURCE_NAMES[resort.snowDepth?.top?.source] ?? ''}{resort.snowDepth?.top?.at ? `, ${ago(resort.snowDepth.top.at)}` : ''}</span>
            </dd>
          </div>
          {#if resort.snowDepth?.bulletin?.top}
            <div>
              <dt>Météo-France estimate</dt>
              <dd>{resort.snowDepth.bulletin.top.cm} cm at {resort.snowDepth.bulletin.top.atAltitude} m</dd>
            </div>
          {/if}
          <div>
            <dt>Fresh at the summit</dt>
            <dd>{cm(resort.recent.summit?.last24hCm)} cm in 24 h, {cm(resort.recent.summit?.last48hCm)} cm in 48 h, {cm(resort.recent.summit?.last7dCm)} cm in 7 days</dd>
          </div>
          <div>
            <dt>Last snowfall</dt>
            <dd>{resort.recent.summit?.lastSnowfall ? `${dayShort(resort.recent.summit.lastSnowfall.date)}, ${cm(resort.recent.summit.lastSnowfall.cm)} cm` : 'none in the last week'}</dd>
          </div>
          {#if lastBulletin}
            <div>
              <dt>Météo-France, {resort.massif?.name}</dt>
              <dd>{lastBulletin.minCm}–{lastBulletin.maxCm} cm in the 24 h to {dayShort(lastBulletin.periodEnds)} 07:00, at {resort.recent.bulletin.altitude} m</dd>
            </div>
          {/if}
        </dl>
      </section>

      <section>
        <h3>Next 7 days at the summit ({resort.summitAlt} m)</h3>
        <div class="scroll">
          <table class="outlook">
            <thead>
              <tr><th scope="col">Day</th><th scope="col">Score</th><th scope="col">Snow cm</th><th scope="col">°C</th><th scope="col">0 °C at</th><th scope="col">Gusts</th><th scope="col">Sun h</th><th scope="col">Risk</th></tr>
            </thead>
            <tbody>
              {#each outlook as { d, sc, i } (d.date)}
                <tr class={{ current: i === dayIdx }}>
                  <th scope="row">{dayShort(d.date)}</th>
                  <td><b>{sc.score ?? '–'}</b></td>
                  <td>{cm(d.summit?.snowCm)}{#if d.ensemble?.snowP90 > 0}<span class="muted"> ({cm(d.ensemble.snowP10)}–{cm(d.ensemble.snowP90)})</span>{/if}</td>
                  <td>{d.summit ? `${Math.round(d.summit.tempMin)}/${Math.round(d.summit.tempMax)}` : '–'}</td>
                  <td>{d.summit?.freezingLevelM ?? '–'}</td>
                  <td>{sc.components.wind?.value ?? '–'}</td>
                  <td>{d.summit?.sunHours ?? '–'}</td>
                  <td><RiskChip level={sc.components.avalanche?.value} estimated={sc.components.avalanche?.label?.includes('estimated')} /></td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <p class="note muted">Snow range: 10th to 90th percentile of the ECMWF ensemble. Striped risk = estimated beyond the bulletin.</p>
      </section>

      <section>
        <h3>How old is this data</h3>
        <ul class="ages">
          <li class="stale-{liftsAge}">Lifts: {rep.reportedAt ? `${FEED_NAMES[rep.source] ?? rep.source}, reported ${ago(rep.reportedAt)}` : 'not published by the resort'}{resort.feedNote ? ` (${resort.feedNote})` : ''}</li>
          <li class="stale-{staleness(fcSource.fetchedAt, lim.forecast)}">Forecast: model run of {fcSource.sourceTime ? `${dayShort(fcSource.sourceTime.slice(0, 10))} ${clock(fcSource.sourceTime)}` : '?'}, downloaded {ago(fcSource.fetchedAt)}{fcSource.stale ? ' (latest download failed)' : ''}</li>
          {#if bulletin}<li class="stale-{staleness(bulletin.writtenAt, lim.avalanche)}">Avalanche bulletin: written {ago(bulletin.writtenAt)}{bulletin.stale ? ' (latest download failed)' : ''}</li>{/if}
        </ul>
      </section>

      <section class="links">
        <a class="full" href="#/resort/{encodeURIComponent(resort.id)}/{data.dates[dayIdx]}">Charts and full page</a>
        {#if resort.links?.snow_report}<a href={resort.links.snow_report} target="_blank" rel="noopener">Snow report</a>{/if}
        {#if resort.links?.skiradar}<a href={resort.links.skiradar} target="_blank" rel="noopener">Webcams and details (skiradar.fr)</a>{/if}
        {#if resort.links?.official && resort.links.official !== resort.links.snow_report}<a href={resort.links.official} target="_blank" rel="noopener">Official site</a>{/if}
        <span class="muted">{drive(resort.drive?.minutes)} from Annecy (no traffic)</span>
      </section>
    </div>
  {/if}
</li>

<style>
  .row {
    position: relative;
    border-bottom: 1px solid var(--hairline);
  }
  .fav {
    position: absolute;
    left: calc(var(--gap) - 11px);
    top: 2.3rem;
    width: var(--tap);
    height: var(--tap);
    display: grid;
    place-items: center;
    background: none;
    border: 0;
    cursor: pointer;
    z-index: 1;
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
  .daytag {
    margin-left: 0.5rem;
    padding: 0.05rem 0.35rem;
    font-size: 0.75rem;
    font-weight: 700;
    vertical-align: middle;
    color: var(--snow);
    border: 1px solid var(--snow);
    border-radius: 2px;
  }
  .head {
    width: 100%;
    display: grid;
    grid-template-columns: 1.6rem 1fr 4.2rem;
    grid-template-areas: 'rank title score' 'rank figs figs';
    column-gap: 0.6rem;
    row-gap: 0.35rem;
    padding: 0.75rem var(--gap);
    background: none;
    border: 0;
    text-align: left;
    cursor: pointer;
  }
  .open .head {
    background: var(--glacier);
  }
  .rank {
    grid-area: rank;
    font-weight: 700;
    color: var(--muted);
    padding-top: 0.2rem;
  }
  .title {
    grid-area: title;
    min-width: 0;
  }
  .name {
    display: block;
    font-size: 1.35rem;
    font-weight: 750;
    line-height: 1.1;
  }
  .sub {
    font-size: 0.8rem;
  }
  .closed {
    color: var(--red);
  }
  .score {
    grid-area: score;
    text-align: right;
  }
  .num {
    display: block;
    font-size: 1.7rem;
    font-weight: 800;
    color: var(--snow);
    line-height: 1;
    margin-bottom: 0.25rem;
  }
  .figs {
    grid-area: figs;
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 0.25rem;
    font-size: 0.82rem;
  }
  .figs {
    max-width: 30rem;
  }
  .figs .v {
    display: flex;
    align-items: flex-end;
    gap: 0.15em;
    height: 1.75rem;
    white-space: nowrap;
  }
  .figs b {
    font-size: 1.15rem;
    font-weight: 700;
  }
  .figs small {
    display: block;
    font-size: 0.7rem;
    color: var(--muted);
  }
  .details {
    padding: 0.2rem var(--gap) 1.2rem calc(var(--gap) + 2.2rem);
    background: var(--glacier);
  }
  section + section {
    margin-top: 1.1rem;
  }
  h3 {
    font-size: 0.95rem;
    font-weight: 700;
    margin-bottom: 0.35rem;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    font-size: 0.85rem;
  }
  .breakdown th {
    text-align: left;
    font-weight: 600;
    white-space: nowrap;
    padding: 0.3rem 0.6rem 0.3rem 0;
    vertical-align: top;
  }
  .breakdown td {
    padding: 0.3rem 0.6rem 0.3rem 0;
    vertical-align: top;
    border-top: 1px solid var(--hairline);
  }
  .breakdown th {
    border-top: 1px solid var(--hairline);
  }
  .pts {
    font-weight: 700;
    white-space: nowrap;
  }
  .lbl {
    color: var(--muted);
  }
  .note {
    font-size: 0.82rem;
    margin-top: 0.4rem;
  }
  .note.alert {
    color: var(--red);
    font-weight: 600;
  }
  .facts {
    margin: 0;
    font-size: 0.88rem;
  }
  .facts div {
    padding: 0.3rem 0;
    border-top: 1px solid var(--hairline);
  }
  .facts dt {
    font-size: 0.78rem;
    color: var(--muted);
  }
  .facts dd {
    margin: 0;
  }
  .src {
    display: block;
    font-size: 0.78rem;
  }
  .scroll {
    overflow-x: auto;
  }
  .outlook th,
  .outlook td {
    padding: 0.3rem 0.45rem 0.3rem 0;
    text-align: left;
    white-space: nowrap;
    border-top: 1px solid var(--hairline);
  }
  .outlook thead th {
    font-weight: 600;
    font-size: 0.75rem;
    color: var(--muted);
    border-top: 0;
  }
  .outlook tr.current {
    font-weight: 700;
  }
  .ages {
    margin: 0;
    padding-left: 1.1rem;
    font-size: 0.85rem;
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1.1rem;
    align-items: center;
    font-size: 0.9rem;
  }
  .links .full {
    color: var(--paper);
    background: var(--ink);
    padding: 0 0.9rem;
    border-radius: 2px;
    text-decoration: none;
  }
  .links a {
    min-height: var(--tap);
    display: inline-flex;
    align-items: center;
    font-weight: 600;
  }
  @media (max-width: 420px) {
    .details {
      padding-left: var(--gap);
    }
  }
</style>
