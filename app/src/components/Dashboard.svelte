<script>
  // The main screen: three ways to choose the day, the recommendation, the best-day
  // note, and every resort ranked. Favourites and filters re-rank in the browser.
  import Pick from './Pick.svelte';
  import ResortRow from './ResortRow.svelte';
  import DayStrip from './DayStrip.svelte';
  import BestDayNote from './BestDayNote.svelte';
  import Filters from './Filters.svelte';
  import { relativeDay, dayShort, dayLong } from '../lib/format.js';
  import { recommend, bestDayFor, firstUsable, weekendIndexes, filteredIds, parisToday, DEFAULT_FILTERS, load, loadList, save } from '../lib/rank.js';

  let { data, now } = $props();

  const today = $derived(parisToday(new Date(now)));
  const start = $derived(firstUsable(data, new Date(now)));

  let view = $state(load('ski.view', { v: 'next' }).v); // 'next' | 'weekend' | 'pick'
  let pickedIdx = $state(null);
  let openId = $state(null);
  let favourites = $state(loadList('ski.favourites'));
  let filters = $state(load('ski.filters', { ...DEFAULT_FILTERS }));

  $effect(() => save('ski.favourites', favourites));
  $effect(() => save('ski.filters', $state.snapshot(filters)));
  $effect(() => save('ski.view', { v: view }));

  const ids = $derived(filteredIds(data, filters, favourites));
  const shownCount = $derived(ids ? ids.length : data.resorts.length);

  // "Next ski day": today until 16:00 (and only before 10:00 by default), else tomorrow.
  const nextIdx = $derived.by(() => {
    const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
    return data.dates[start] === today && h >= 10 ? Math.min(start + 1, data.dates.length - 1) : start;
  });
  const dayIdx = $derived(view === 'pick' && pickedIdx != null ? Math.max(pickedIdx, start) : nextIdx);
  const weekend = $derived(weekendIndexes(data, new Date(now)));
  const wkIdx = $derived(view === 'weekend' ? weekend : [dayIdx]);

  const recs = $derived(Object.fromEntries(wkIdx.map((i) => [i, recommend(data, i, ids)])));
  const bests = $derived(Object.fromEntries(wkIdx.map((i) => [i, bestDayFor(data, i, ids, new Date(now))])));

  // Ranking: one day, or for the weekend each resort's better day.
  const rows = $derived.by(() => {
    const byId = Object.fromEntries(data.resorts.map((r) => [r.id, r]));
    const pool = data.resorts.filter((r) => !ids || ids.includes(r.id));
    const scored = [];
    const rest = [];
    for (const r of pool) {
      let best = null;
      for (const i of wkIdx) {
        const sc = r.scores[i]?.score;
        if (sc != null && (!best || sc > best.score)) best = { score: sc, i };
      }
      if (best) scored.push({ r: byId[r.id], ...best });
      else rest.push({ r, score: null, i: wkIdx[0] });
    }
    scored.sort((a, b) => b.score - a.score);
    rest.sort((a, b) => a.r.name.localeCompare(b.r.name));
    return [...scored, ...rest];
  });

  function setView(v) {
    view = v;
    openId = null;
  }
  function goDay(date) {
    pickedIdx = data.dates.indexOf(date);
    view = 'pick';
    openId = null;
    scrollTo({ top: 0, behavior: 'smooth' });
  }
  function toggleFav(id) {
    favourites = favourites.includes(id) ? favourites.filter((x) => x !== id) : [...favourites, id];
  }
  function show(id) {
    openId = id;
    requestAnimationFrame(() => document.getElementById(`resort-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
  const dayLabel = (i) => relativeDay(data.dates[i], today);
</script>

<nav class="views" aria-label="Which day">
  <button type="button" aria-pressed={view === 'next'} onclick={() => setView('next')}>{dayLabel(nextIdx)}</button>
  <button type="button" aria-pressed={view === 'weekend'} onclick={() => setView('weekend')} disabled={!weekend.length}>This weekend</button>
  <button type="button" aria-pressed={view === 'pick'} onclick={() => { pickedIdx ??= nextIdx; setView('pick'); }}>Pick a day</button>
</nav>

{#if view === 'pick'}
  <DayStrip {data} {start} selected={dayIdx} {ids} onPick={(i) => { pickedIdx = i; openId = null; }} />
{/if}

<Filters {data} bind:filters favouriteCount={favourites.length} shown={shownCount} total={data.resorts.length} />

<main class="layout">
  <div class="left">
    {#if view === 'weekend'}
      {#if !weekend.length}
        <p class="empty">No weekend day left within the 7-day forecast.</p>
      {/if}
      {#each weekend as i (i)}
        <BestDayNote best={bests[i]} {today} onGo={goDay} />
        <Pick {data} dayIdx={i} rec={recs[i]} {today} onShow={show} compact />
      {/each}
      {#if weekend.length === 1}
        <p class="note muted">{data.days[weekend[0]].weekday === 6 ? 'Sunday is beyond the 7-day forecast: check again on Monday or Tuesday.' : 'Only Sunday is left this weekend.'}</p>
      {/if}
    {:else}
      <BestDayNote best={bests[dayIdx]} {today} onGo={goDay} />
      <Pick {data} {dayIdx} rec={recs[dayIdx]} {today} onShow={show} />
    {/if}
  </div>

  <div class="right">
    <h2 class="list-title">
      {ids ? 'Matching resorts' : 'All resorts'}{#if view === 'weekend'} this weekend, on their better day{:else}, {['Today', 'Tomorrow'].includes(dayLabel(dayIdx)) ? `${dayLabel(dayIdx).toLowerCase()} (${dayLong(data.dates[dayIdx])})` : dayLong(data.dates[dayIdx])}{/if}
    </h2>
    {#if !rows.length}
      <p class="empty">No resort matches these filters.</p>
    {/if}
    <ol class="list">
      {#each rows as row, k (row.r.id)}
        <ResortRow
          resort={row.r}
          dayIdx={row.i}
          {data}
          rank={row.score != null ? k + 1 : null}
          open={openId === row.r.id}
          onToggle={() => (openId = openId === row.r.id ? null : row.r.id)}
          fav={favourites.includes(row.r.id)}
          onFav={() => toggleFav(row.r.id)}
          dayTag={view === 'weekend' && weekend.length > 1 && row.score != null ? dayShort(data.dates[row.i]).split(' ')[0] : null}
        />
      {/each}
    </ol>
  </div>
</main>

<style>
  .views {
    display: flex;
    border-bottom: 1px solid var(--hairline);
  }
  .views button {
    flex: 1;
    min-height: var(--tap);
    background: none;
    border: 0;
    border-bottom: 3px solid transparent;
    font-weight: 650;
    cursor: pointer;
  }
  .views button[aria-pressed='true'] {
    border-bottom-color: var(--snow);
    color: var(--snow);
  }
  .views button:disabled {
    color: var(--muted);
    cursor: default;
  }
  .list-title {
    font-size: 1rem;
    padding: 1rem var(--gap) 0.4rem;
    border-bottom: 1px solid var(--hairline);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .empty,
  .note {
    padding: 1rem var(--gap);
  }
  .note {
    font-size: 0.85rem;
  }
  @media (min-width: 960px) {
    .layout {
      display: grid;
      grid-template-columns: minmax(22rem, 2fr) 3fr;
      align-items: start;
    }
    .left {
      position: sticky;
      top: 3.2rem;
      max-height: calc(100dvh - 3.2rem);
      overflow-y: auto;
      border-right: 1px solid var(--hairline);
    }
    .views {
      max-width: 36rem;
    }
  }
</style>
