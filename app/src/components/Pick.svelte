<script>
  // The recommendation: where to go on the chosen day, then the evidence for it.
  // Order on a phone: the answer, anything that changes the plan, the figures behind it,
  // how the score is made, the alternatives, then the one action.
  import RiskChip from './RiskChip.svelte';
  import FactorRows from './FactorRows.svelte';
  import BestDayNote from './BestDayNote.svelte';
  import { relativeDay, dayLong, drive, cm, sentence } from '../lib/format.js';

  // rec: the recommendation for this day (already filtered); best: the nearby-days check;
  // scope: how many resorts it was chosen from when filters are on; compact: weekend view.
  let { data, dayIdx, rec, best = null, today, onShow, onGo, scope = null, compact = false } = $props();

  const date = $derived(data.dates[dayIdx]);
  const crowd = $derived(data.recommendations[date]?.crowd);
  const byId = $derived(Object.fromEntries(data.resorts.map((r) => [r.id, r])));
  const resort = $derived(rec?.pick ? byId[rec.pick.id] : null);
  const s = $derived(resort?.scores[dayIdx]);
  const day = $derived(resort?.days[dayIdx]);
  const rel = $derived(relativeDay(date, today));
</script>

<section class={['pick', { compact }]} aria-labelledby="pick-name-{dayIdx}">
  <p class="when">
    {['Today', 'Tomorrow'].includes(rel) ? `${rel}, ` : ''}{dayLong(date)}{#if scope}<span class="muted">. {scope}</span>{/if}
  </p>

  {#if !resort}
    <h1 class="name narrow">No resort to recommend</h1>
    <p class="muted">No resort matches for this day. Try clearing the filters under the list.</p>
  {:else}
    <h1 id="pick-name-{dayIdx}" class="name narrow">{resort.name}</h1>
    <p class="where muted">
      {resort.area && resort.area !== resort.massif?.name ? `${resort.area}, ` : ''}{resort.massif?.name} massif, {drive(resort.drive?.minutes)} from Annecy
    </p>

    <div class="verdict">
      <p class="score"><span class="num narrow">{s.score}</span><span class="of muted">out of 100</span></p>
      {#if s.reasons.length}<p class="why">{sentence(s.reasons.slice(0, 3))}</p>{/if}
    </div>

    {#if best}<BestDayNote {best} {today} {onGo} part="change" />{/if}

    <dl class="board">
      <div><dt>Overnight</dt><dd><b class="narrow">{cm(day.summit?.windows?.overnight)}</b> cm</dd></div>
      <div><dt>Sun</dt><dd><b class="narrow">{day.summit?.sunHours ?? '–'}</b> h</dd></div>
      <div><dt>Gusts</dt><dd><b class="narrow">{s.components.wind?.value ?? '–'}</b> km/h</dd></div>
      <div><dt>Avalanche</dt><dd><RiskChip level={s.components.avalanche?.value} estimated={s.components.avalanche?.label?.includes('estimated')} size="large" /></dd></div>
      <div>
        <dt>Lifts</dt>
        <dd>
          {#if resort.report.liftsOpen != null}<b class="narrow">{resort.report.liftsOpen}</b>/{resort.report.liftsTotal}{:else}<span class="muted">not published</span>{/if}
        </dd>
      </div>
    </dl>

    {#each s.warnings.filter((w) => w.kind === 'avalanche') as w}
      <p class="warning">{w.text}</p>
    {/each}

    {#if !compact}
      <h2 class="sub">How the {s.score} is made</h2>
      <FactorRows components={s.components} />
    {/if}

    {#if best}<BestDayNote {best} {today} {onGo} part="checked" />{/if}

    <p class="meta muted">
      Forecast confidence {s.confidence.level}{s.confidence.reasons.length ? ` (${s.confidence.reasons.join(', ')})` : ''}.
      {#if crowd?.points}Busier than usual: {crowd.reasons.join(', ')}.{/if}
    </p>

    {#if rec.alternatives.length && !compact}
      <div class="alts">
        <h2 class="sub">Also good</h2>
        <ul>
          {#each rec.alternatives as a}
            <li>
              <button type="button" onclick={() => onShow(a.id)}>
                <span class="alt-name narrow">{a.name}</span>
                <span class="alt-score narrow">{a.score}</span>
                <span class="alt-why muted">{sentence(a.reasons.slice(0, 2))}</span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <a class="action go" href="#/resort/{encodeURIComponent(resort.id)}/{date}">Charts and all conditions for {resort.name}</a>
  {/if}
</section>

<style>
  .pick {
    background: var(--glacier);
    padding: 1.1rem var(--gap) 1.4rem;
  }
  .pick + :global(.pick) {
    border-top: 1px solid var(--hairline);
  }
  .when {
    font-weight: 600;
    font-size: 0.95rem;
  }
  .name {
    font-size: clamp(2.7rem, 14vw, 4.6rem);
    line-height: 0.92;
    font-weight: 800;
    letter-spacing: -0.015em;
    margin-top: 0.3rem;
    overflow-wrap: anywhere;
  }
  .compact .name {
    font-size: clamp(2rem, 9vw, 3rem);
  }
  .where {
    margin-top: 0.45rem;
    font-size: 0.92rem;
  }
  .verdict {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    column-gap: 0.9rem;
    margin-top: 1rem;
  }
  .score {
    display: grid;
    justify-items: start;
  }
  .num {
    font-size: 3.6rem;
    line-height: 0.85;
    font-weight: 800;
    color: var(--snow);
  }
  .compact .num {
    font-size: 2.6rem;
  }
  .of {
    font-size: 0.75rem;
    margin-top: 0.3rem;
  }
  .why {
    font-size: 1.05rem;
    font-weight: 600;
    line-height: 1.3;
  }
  .board {
    display: grid;
    grid-template-columns: 1.15fr 0.85fr 1.1fr 1.1fr 0.9fr;
    gap: 0.25rem;
    margin: 1.1rem 0 0;
    padding: 0.75rem 0 0;
    border-top: 1px solid var(--hairline);
  }
  .board dt {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .board dd {
    margin: 0.1rem 0 0;
    font-size: 0.85rem;
    white-space: nowrap;
  }
  .board b {
    font-size: 1.65rem;
    font-weight: 750;
    line-height: 1.1;
  }
  .warning {
    margin-top: 0.8rem;
    padding: 0.5rem 0.7rem;
    border-left: 4px solid var(--risk-4);
    background: var(--paper);
    font-weight: 600;
  }
  .sub {
    font-size: 0.95rem;
    font-weight: 600;
    margin: 1.3rem 0 0.35rem;
  }
  .meta {
    margin-top: 0.6rem;
    font-size: 0.84rem;
  }
  .alts ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .alts button {
    width: 100%;
    min-height: var(--tap);
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: baseline;
    column-gap: 0.6rem;
    text-align: left;
    background: none;
    border: 0;
    border-top: 1px solid var(--hairline);
    padding: 0.5rem 0;
    cursor: pointer;
  }
  .alt-name {
    font-size: 1.35rem;
    font-weight: 750;
    line-height: 1.1;
  }
  .alt-score {
    font-weight: 800;
    color: var(--snow);
    font-size: 1.4rem;
    line-height: 1.1;
  }
  .alt-why {
    grid-column: 1 / -1;
    font-size: 0.85rem;
  }
  .go {
    margin-top: 1.1rem;
  }
</style>
