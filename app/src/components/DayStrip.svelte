<script>
  // The week at a glance: each day's best score. Tap a day to see it.
  import { recommend } from '../lib/rank.js';
  let { data, start, selected, ids, onPick } = $props();

  const days = $derived(
    data.dates.map((date, i) => {
      const rec = recommend(data, i, ids);
      return { date, i, score: rec.pick?.score ?? null, conf: rec.pick?.confidence ?? null, crowd: data.recommendations[date]?.crowd?.points ?? 0, day: data.days[i] };
    }).filter((d) => d.i >= start),
  );
  const fmt = (date, opt) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', opt);
</script>

<div class="strip" role="group" aria-label="Choose a day">
  {#each days as d (d.date)}
    <button type="button" aria-pressed={selected === d.i} class={{ low: d.conf === 'low', weekend: d.day.weekday === 0 || d.day.weekday === 6 }} onclick={() => onPick(d.i)}>
      <span class="wd">{fmt(d.date, { weekday: 'short' })}</span>
      <span class="dt">{fmt(d.date, { day: 'numeric' })}</span>
      <span class="sc narrow">{d.score ?? '–'}</span>
      <span class="bar"><span style="height: {d.score ?? 0}%"></span></span>
    </button>
  {/each}
</div>
<p class="legend muted">Best score each day. Dotted: uncertain forecast. Weekends and holidays are busier.</p>

<style>
  .strip {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(3.2rem, 1fr);
    gap: 2px;
    overflow-x: auto;
    padding: 0.5rem var(--gap) 0;
  }
  button {
    display: grid;
    grid-template-rows: auto auto auto 2.2rem;
    justify-items: center;
    gap: 0.05rem;
    min-height: var(--tap);
    padding: 0.35rem 0.2rem 0.3rem;
    background: none;
    border: 1px solid transparent;
    border-radius: 3px;
    cursor: pointer;
  }
  button[aria-pressed='true'] {
    background: var(--glacier);
    border-color: var(--snow);
  }
  .wd {
    font-size: 0.78rem;
    font-weight: 600;
  }
  .weekend .wd {
    color: var(--snow);
  }
  .dt {
    font-size: 0.78rem;
    color: var(--muted);
  }
  .sc {
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1.1;
  }
  .low .sc {
    text-decoration: underline dotted 2px;
    text-underline-offset: 0.18em;
    color: var(--muted);
  }
  .bar {
    width: 0.9rem;
    height: 100%;
    display: flex;
    align-items: flex-end;
    background: var(--hairline);
  }
  .bar span {
    width: 100%;
    background: var(--snow);
  }
  .low .bar span {
    background: var(--snow-soft);
  }
  .legend {
    font-size: 0.75rem;
    padding: 0.3rem var(--gap) 0.5rem;
    border-bottom: 1px solid var(--hairline);
  }
</style>
