<script>
  // The main screen: three ways to choose the day, the recommendation, the best-day
  // note, and every resort ranked. Favourites and filters re-rank in the browser.
  import Pick from './Pick.svelte';
  import ResortRow from './ResortRow.svelte';
  import DayStrip from './DayStrip.svelte';
  import Filters from './Filters.svelte';
  import { relativeDay, dayShort, dayLong } from '../lib/format.js';
  import { recommend, bestDayFor, firstUsable, weekendIndexes, filteredIds, parisToday } from '../lib/rank.js';
  import { prefs, toggleFavourite } from '../lib/prefs.svelte.js';

  let { data, now } = $props();

  const today = $derived(parisToday(new Date(now)));
  const start = $derived(firstUsable(data, new Date(now)));

  let pickedIdx = $state(null);
  let openId = $state(null);
  const view = $derived(prefs.view); // 'next' | 'weekend' | 'pick'
  const favourites = $derived(prefs.favourites);

  const ids = $derived(filteredIds(data, prefs.filters, prefs.favourites));
  const shownCount = $derived(ids ? ids.length : data.resorts.length);
  // Name the selection when filters narrow it.
  const scope = $derived(ids ? (prefs.filters.favouritesOnly ? `Best of your ${ids.length} favourite${ids.length === 1 ? '' : 's'}` : `Best of ${ids.length} matching resort${ids.length === 1 ? '' : 's'}`) : null);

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
    prefs.view = v;
    openId = null;
  }
  function goDay(date) {
    pickedIdx = data.dates.indexOf(date);
    prefs.view = 'pick';
    openId = null;
    scrollTo({ top: 0, behavior: 'smooth' });
  }
  const toggleFav = toggleFavourite;
  function show(id) {
    openId = id;
    requestAnimationFrame(() => document.getElementById(`resort-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
  const dayLabel = (i) => relativeDay(data.dates[i], today);
</script>

<main class="layout">
  <div class="left">
    <nav class="views" aria-label="Which day">
      <button type="button" aria-pressed={view === 'next'} onclick={() => setView('next')}>{dayLabel(nextIdx)}</button>
      <button type="button" aria-pressed={view === 'weekend'} onclick={() => setView('weekend')} disabled={!weekend.length}>This weekend</button>
      <button type="button" aria-pressed={view === 'pick'} onclick={() => { pickedIdx ??= nextIdx; setView('pick'); }}>Pick a day</button>
    </nav>

    {#if view === 'pick'}
      <DayStrip {data} {start} selected={dayIdx} {ids} onPick={(i) => { pickedIdx = i; openId = null; }} />
    {/if}

    {#if view === 'weekend'}
      {#if !weekend.length}
        <p class="empty">No weekend day left within the 7-day forecast.</p>
      {/if}
      {#each weekend as i (i)}
        <Pick {data} dayIdx={i} rec={recs[i]} best={bests[i]} {today} {scope} onShow={show} onGo={goDay} compact />
      {/each}
      {#if weekend.length === 1}
        <p class="note muted">{data.days[weekend[0]].weekday === 6 ? 'Sunday is beyond the 7-day forecast: check again on Monday or Tuesday.' : 'Only Sunday is left this weekend.'}</p>
      {/if}
    {:else}
      <Pick {data} {dayIdx} rec={recs[dayIdx]} best={bests[dayIdx]} {today} {scope} onShow={show} onGo={goDay} />
    {/if}
  </div>

  <div class="right">
    <div class="list-head">
    <h2 class="list-title">
      {ids ? 'Matching resorts' : 'All resorts'}{#if view === 'weekend'} this weekend, on their better day{:else}, {['Today', 'Tomorrow'].includes(dayLabel(dayIdx)) ? `${dayLabel(dayIdx).toLowerCase()} (${dayLong(data.dates[dayIdx])})` : dayLong(data.dates[dayIdx])}{/if}
    </h2>
    <Filters {data} bind:filters={prefs.filters} favouriteCount={favourites.length} shown={shownCount} total={data.resorts.length} />
    </div>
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
    background: var(--paper);
  }
  .views button {
    flex: 1 1 auto;
    padding: 0 0.5rem;
    white-space: nowrap;
    min-height: var(--tap);
    background: none;
    border: 0;
    box-shadow: inset 0 -3px 0 transparent;
    font-weight: 600;
    color: var(--muted);
    cursor: pointer;
  }
  .views button[aria-pressed='true'] {
    box-shadow: inset 0 -3px 0 var(--snow);
    color: var(--ink);
  }
  .views button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .list-head {
    border-bottom: 1px solid var(--hairline);
  }
  .list-title {
    font-size: 1rem;
    font-weight: 600;
    padding: 1.2rem var(--gap) 0;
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
      grid-template-columns: minmax(23rem, 2fr) 3fr;
      align-items: start;
    }
    .left {
      position: sticky;
      top: var(--head-h);
      max-height: calc(100dvh - var(--head-h));
      overflow-y: auto;
      overscroll-behavior: contain;
      border-right: 1px solid var(--hairline);
      background: var(--glacier);
    }
    .left,
    .right {
      --gap: 1.5rem;
    }
  }
</style>
