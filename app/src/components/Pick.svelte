<script>
  // The recommendation: where to go on the chosen day, and why.
  import ScoreBar from './ScoreBar.svelte';
  import RiskChip from './RiskChip.svelte';
  import { relativeDay, dayLong, drive, cm } from '../lib/format.js';

  // rec: the recommendation for this day (already filtered); compact: smaller, for the weekend view.
  let { data, dayIdx, rec, today, onShow, compact = false } = $props();

  const date = $derived(data.dates[dayIdx]);
  const crowd = $derived(data.recommendations[date]?.crowd);
  const byId = $derived(Object.fromEntries(data.resorts.map((r) => [r.id, r])));
  const resort = $derived(rec?.pick ? byId[rec.pick.id] : null);
  const s = $derived(resort?.scores[dayIdx]);
  const day = $derived(resort?.days[dayIdx]);
</script>

<section class={['pick', { compact }]} aria-labelledby="pick-name-{dayIdx}">
  <p class="when">{['Today', 'Tomorrow'].includes(relativeDay(date, today)) ? `${relativeDay(date, today)}, ` : ''}{dayLong(date)}</p>

  {#if !resort}
    <h1 class="name narrow">No resort to recommend</h1>
    <p class="muted">No resort matches for this day. Try clearing the filters.</p>
  {:else}
    <h1 id="pick-name-{dayIdx}" class="name narrow">{resort.name}</h1>
    <p class="where muted">
      {resort.area && resort.area !== resort.massif?.name ? `${resort.area}, ` : ''}{resort.massif?.name} massif, {drive(resort.drive?.minutes)} from Annecy
    </p>

    <div class="score">
      <span class="num narrow">{s.score}</span>
      <span class="of muted">out of 100</span>
    </div>
    <ScoreBar components={s.components} height={16} legend={!compact} />

    {#if s.reasons.length}
      <ul class="reasons">
        {#each s.reasons.slice(0, 3) as r}
          <li>{r}</li>
        {/each}
      </ul>
    {/if}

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

    <p class="meta muted">
      Forecast confidence {s.confidence.level}{s.confidence.reasons.length ? ` (${s.confidence.reasons.join(', ')})` : ''}.
      {#if crowd?.points}Busier than usual: {crowd.reasons.join(', ')}.{/if}
    </p>

    {#if rec.alternatives.length && !compact}
      <div class="alts">
        <h2>Also good</h2>
        <ul>
          {#each rec.alternatives as a}
            <li>
              <button type="button" onclick={() => onShow(a.id)}>
                <span class="alt-name narrow">{a.name}</span>
                <span class="alt-score">{a.score}</span>
                <span class="alt-why muted">{a.reasons.slice(0, 2).join(', ')}</span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <a class="details" href="#/resort/{encodeURIComponent(resort.id)}/{date}">Charts and all conditions for {resort.name}</a>
  {/if}
</section>

<style>
  .pick {
    background: var(--glacier);
    padding: 1.1rem var(--gap) 1.25rem;
    border-bottom: 1px solid var(--hairline);
  }
  .when {
    font-weight: 600;
    font-size: 0.95rem;
  }
  .compact .name {
    font-size: clamp(2rem, 9vw, 3rem);
  }
  .compact .num {
    font-size: 2.2rem;
  }
  .name {
    font-size: clamp(2.6rem, 13vw, 4.4rem);
    line-height: 0.95;
    font-weight: 800;
    letter-spacing: -0.01em;
    margin-top: 0.35rem;
    overflow-wrap: anywhere;
  }
  .where {
    margin-top: 0.4rem;
    font-size: 0.92rem;
  }
  .score {
    display: flex;
    align-items: baseline;
    gap: 0.45rem;
    margin: 0.9rem 0 0.4rem;
  }
  .num {
    font-size: 3rem;
    line-height: 1;
    font-weight: 800;
    color: var(--snow);
  }
  .reasons {
    margin: 0.9rem 0 0;
    padding-left: 1.1rem;
    font-size: 1.05rem;
    font-weight: 550;
  }
  .board {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 0.25rem;
    margin: 1rem 0 0;
    padding: 0.7rem 0 0;
    border-top: 1px solid var(--hairline);
  }
  .board div {
    min-width: 0;
  }
  .board dt {
    font-size: 0.74rem;
    color: var(--muted);
  }
  .board dd {
    margin: 0.1rem 0 0;
    font-size: 0.85rem;
  }
  .board b {
    font-size: 1.6rem;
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
  .meta {
    margin-top: 0.8rem;
    font-size: 0.86rem;
  }
  .alts {
    margin-top: 1rem;
  }
  .alts h2 {
    font-size: 0.95rem;
    font-weight: 650;
  }
  .alts ul {
    list-style: none;
    margin: 0.3rem 0 0;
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
    padding: 0.45rem 0;
    cursor: pointer;
  }
  .alt-name {
    font-size: 1.25rem;
    font-weight: 700;
  }
  .alt-score {
    font-weight: 700;
    color: var(--snow);
    font-size: 1.15rem;
  }
  .alt-why {
    grid-column: 1 / -1;
    font-size: 0.85rem;
  }
  .details {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
    margin-top: 0.9rem;
    min-height: var(--tap);
    padding: 0 1rem;
    background: var(--ink);
    color: var(--paper);
    border: 0;
    border-radius: 2px;
    font-weight: 600;
    cursor: pointer;
  }
</style>
