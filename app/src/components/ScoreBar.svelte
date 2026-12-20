<script>
  // The score made visible: one segment per factor, sized by the points it earned.
  import { FACTORS } from '../lib/format.js';
  let { components = {}, height = 14, legend = false } = $props();

  const COLORS = {
    fresh_snow: 'var(--snow)',
    snow_depth: 'var(--snow-2)',
    snow_quality: 'var(--snow-3)',
    wind: 'var(--slate)',
    visibility: 'var(--slate-2)',
    open_terrain: 'var(--ink)',
    avalanche: 'var(--slate-3)',
  };
  const parts = $derived(
    FACTORS.map((f) => ({ ...f, points: components[f.key]?.points ?? 0, max: components[f.key]?.weight ?? 0, color: COLORS[f.key] })),
  );
</script>

<div class="bar" style="height: {height}px" role="img" aria-label="Score made of: {parts.map((p) => `${p.name} ${Math.round(p.points)} of ${p.max}`).join(', ')}">
  {#each parts as p (p.key)}
    {#if p.points > 0}
      <span style="width: {p.points}%; background: {p.color}" title="{p.name}: {p.points} of {p.max}"></span>
    {/if}
  {/each}
</div>

{#if legend}
  <ul class="legend">
    {#each parts as p (p.key)}
      <li>
        <span class="swatch" style="background: {p.color}"></span>
        <span class="name">{p.name}</span>
        <span class="pts">{Math.round(p.points)}<span class="muted">/{p.max}</span></span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .bar {
    display: flex;
    gap: 2px;
    width: 100%;
    background: var(--hairline);
    border-radius: 1px;
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
  }
  .legend {
    list-style: none;
    margin: 0.6rem 0 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
    gap: 0.15rem 1rem;
    font-size: 0.82rem;
  }
  .legend li {
    display: grid;
    grid-template-columns: 0.7rem 1fr auto;
    align-items: center;
    gap: 0.4rem;
  }
  .swatch {
    width: 0.7rem;
    height: 0.7rem;
  }
  .pts {
    font-weight: 600;
  }
</style>
