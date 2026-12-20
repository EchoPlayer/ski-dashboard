<script>
  // Favourites only, resort size, summit altitude, massif. Saved on this device.
  import { SIZE_LABELS, ALT_LABELS, DEFAULT_FILTERS, activeFilterCount } from '../lib/rank.js';
  let { data, filters = $bindable(), favouriteCount = 0, shown, total } = $props();
  let open = $state(false);
  const massifs = $derived([...new Map(data.resorts.map((r) => [r.massif?.id, r.massif?.name])).entries()].filter(([id]) => id != null).sort((a, b) => a[1].localeCompare(b[1])));
  const count = $derived(activeFilterCount(filters));
</script>

<div class="filters">
  <div class="bar">
    <button type="button" class="toggle" aria-expanded={open} onclick={() => (open = !open)}>
      Filters{count ? ` (${count})` : ''}
    </button>
    <span class="muted count">{shown} of {total} resorts</span>
    {#if count}<button type="button" class="clear" onclick={() => (filters = { ...DEFAULT_FILTERS })}>Clear</button>{/if}
  </div>

  {#if open}
    <div class="panel">
      <label class="check">
        <input type="checkbox" bind:checked={filters.favouritesOnly} disabled={!favouriteCount && !filters.favouritesOnly} />
        Favourites only {favouriteCount ? `(${favouriteCount})` : '(tap the star on a resort to add one)'}
      </label>

      <fieldset>
        <legend>Size</legend>
        {#each Object.entries(SIZE_LABELS) as [k, label]}
          <label class="opt"><input type="radio" name="size" value={k} bind:group={filters.size} />{label}</label>
        {/each}
      </fieldset>

      <fieldset>
        <legend>Summit at least</legend>
        {#each Object.entries(ALT_LABELS) as [k, label]}
          <label class="opt"><input type="radio" name="alt" value={Number(k)} bind:group={filters.minSummit} />{label}</label>
        {/each}
      </fieldset>

      <label class="select">
        Massif
        <select bind:value={filters.massif}>
          <option value="any">All massifs</option>
          {#each massifs as [id, name]}<option value={String(id)}>{name}</option>{/each}
        </select>
      </label>
      <p class="muted hint">Small: under 15 lifts. Medium: 15–39. Large: 40 or more, or part of a big linked area.</p>
    </div>
  {/if}
</div>

<style>
  .filters {
    border-bottom: 1px solid var(--hairline);
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0 var(--gap);
  }
  .toggle,
  .clear {
    min-height: var(--tap);
    background: none;
    border: 0;
    font-weight: 700;
    color: var(--snow);
    cursor: pointer;
    padding: 0;
  }
  .count {
    font-size: 0.85rem;
    flex: 1;
  }
  .panel {
    padding: 0.2rem var(--gap) 0.9rem;
    display: grid;
    gap: 0.7rem;
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  legend {
    font-size: 0.82rem;
    font-weight: 650;
    margin-bottom: 0.25rem;
    width: 100%;
  }
  .opt {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--hairline);
    border-radius: 2px;
    cursor: pointer;
    font-size: 0.9rem;
  }
  .opt:has(input:checked) {
    border-color: var(--snow);
    background: var(--glacier);
    color: var(--snow);
    font-weight: 650;
  }
  .opt input {
    accent-color: var(--snow);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--tap);
    font-weight: 600;
  }
  .check input {
    width: 1.2rem;
    height: 1.2rem;
    accent-color: var(--snow);
  }
  .select {
    display: grid;
    gap: 0.25rem;
    font-size: 0.82rem;
    font-weight: 650;
  }
  select {
    min-height: var(--tap);
    font: inherit;
    font-size: 1rem;
    font-weight: 400;
    padding: 0 0.5rem;
    border: 1px solid var(--hairline);
    border-radius: 2px;
    background: var(--paper);
    color: var(--ink);
  }
  .hint {
    font-size: 0.78rem;
  }
</style>
