<script>
  // How the score is made: one row per factor, heaviest first. Each bar is as long as the
  // factor's weight and filled by the points it earned, so the filled parts add up to the score.
  // explain: add the sentence behind each factor (what was measured).
  import { FACTORS } from '../lib/format.js';
  let { components = {}, explain = false } = $props();

  const rows = $derived.by(() => {
    const list = FACTORS.map((f) => ({ ...f, c: components[f.key] })).filter((r) => r.c);
    const top = Math.max(1, ...list.map((r) => r.c.weight ?? 0));
    return list
      .sort((a, b) => (b.c.weight ?? 0) - (a.c.weight ?? 0))
      .map((r) => {
        const pts = r.c.points != null ? Math.round(r.c.points) : null;
        const max = r.c.weight ?? 0;
        return { ...r, pts, max, len: (max / top) * 100, fill: pts != null && max ? (r.c.points / max) * 100 : 0 };
      });
  });
</script>

<ul class={['factors', { explain }]}>
  {#each rows as r (r.key)}
    <li>
      <span class="name">{r.name}</span>
      <span class="bar" aria-hidden="true"><span class="meter" style="width: {r.len}%"><span style="width: {r.fill}%"></span></span></span>
      <span class="pts"><b>{r.pts ?? '–'}</b><span class="muted">/{r.max}</span></span>
      {#if explain && r.c.label}<span class="why muted">{r.c.label}</span>{/if}
    </li>
  {/each}
</ul>

<style>
  .factors {
    list-style: none;
    margin: 0;
    padding: 0;
    font-size: 0.86rem;
  }
  li {
    display: grid;
    grid-template-columns: 6.6rem minmax(0, 1fr) 2.9rem;
    align-items: center;
    column-gap: 0.7rem;
    min-height: 1.75rem;
  }
  .name {
    white-space: nowrap;
  }
  .pts {
    text-align: right;
    white-space: nowrap;
  }
  .pts b {
    font-weight: 650;
  }
  .explain li {
    padding: 0.4rem 0;
    border-top: 1px solid var(--hairline);
    row-gap: 0.15rem;
  }
  .explain .name {
    font-weight: 600;
  }
  .why {
    grid-column: 1 / -1;
    font-size: 0.82rem;
    line-height: 1.4;
  }
  @media (min-width: 700px) {
    .explain li {
      grid-template-columns: 7.4rem 9rem 2.9rem minmax(0, 1fr);
    }
    .explain .why {
      grid-column: 4;
      padding-left: 0.6rem;
    }
  }
</style>
