<script>
  import { onMount } from 'svelte';
  import { loadLatest } from './lib/data.js';
  import { ago, staleness, dayShort, relativeDay } from './lib/format.js';
  import Pick from './components/Pick.svelte';
  import ResortRow from './components/ResortRow.svelte';
  import Status from './components/Status.svelte';

  let data = $state(null);
  let error = $state(null);
  let route = $state(location.hash);
  let dayIdx = $state(1);
  let openId = $state(null);
  let now = $state(Date.now());

  async function refresh() {
    try {
      data = await loadLatest();
      error = null;
      now = Date.now();
    } catch (e) {
      error = e.message;
    }
  }

  onMount(() => {
    refresh().then(() => {
      // Before 10:00 show today; later, tomorrow.
      if (data) dayIdx = !data.views.todayOver && new Date().getHours() < 10 ? 0 : 1;
    });
    const onHash = () => (route = location.hash);
    addEventListener('hashchange', onHash);
    // Fetch again when the app comes back to the foreground, and tick the "ago" labels.
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    const tick = setInterval(() => (now = Date.now()), 60_000);
    return () => {
      removeEventListener('hashchange', onHash);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(tick);
    };
  });

  const date = $derived(data?.dates[dayIdx]);
  const ranked = $derived.by(() => {
    if (!data) return [];
    const rec = data.recommendations[date];
    const byId = Object.fromEntries(data.resorts.map((r) => [r.id, r]));
    const scoredIds = new Set(rec.ranking.map((x) => x.id));
    const rest = data.resorts.filter((r) => !scoredIds.has(r.id)).sort((a, b) => a.name.localeCompare(b.name));
    return [...rec.ranking.map((x) => byId[x.id]), ...rest];
  });
  const age = $derived(data ? staleness(data.generatedAt, { amber: data.staleHours?.whole_dataset_banner ?? 6, red: 24 }, now) : 'unknown');
  const failing = $derived(data ? Object.values(data.sources).filter((s) => !s.ok && !s.reused).length : 0);

  function show(id) {
    openId = id;
    requestAnimationFrame(() => document.getElementById(`resort-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
</script>

<header class="top">
  <a class="brand narrow" href="#/">Where to ski</a>
  {#if data}
    <a class="updated stale-{age}" href="#/status">
      Updated {ago(data.generatedAt, now)}{failing ? `, ${failing} source${failing > 1 ? 's' : ''} failing` : ''}
    </a>
  {/if}
</header>

{#if error && !data}
  <main class="message">
    <h1 class="narrow">No data to show</h1>
    <p>{error} Check your connection and pull down to try again.</p>
  </main>
{:else if !data}
  <main class="message"><p class="muted">Loading conditions…</p></main>
{:else if route === '#/status'}
  <main><Status {data} /></main>
{:else}
  {#if age === 'red' || age === 'amber'}
    <p class="banner">This data is from {ago(data.generatedAt, now)}. The scheduled update may have stopped: see <a href="#/status">data status</a>.</p>
  {/if}
  <nav class="days" aria-label="Day">
    {#each [0, 1] as i}
      <button type="button" aria-pressed={dayIdx === i} onclick={() => { dayIdx = i; openId = null; }}>
        {relativeDay(data.dates[i], data.today)} <span class="muted">{dayShort(data.dates[i])}</span>
      </button>
    {/each}
  </nav>
  <main class="layout">
    <div class="left"><Pick {data} {dayIdx} onShow={show} /></div>
    <div class="right">
      <h2 class="list-title">All resorts, {relativeDay(date, data.today).toLowerCase()}</h2>
      <ol class="list">
        {#each ranked as r, k (r.id)}
          <ResortRow resort={r} {dayIdx} {data} rank={r.scores[dayIdx].score != null ? k + 1 : null} open={openId === r.id} onToggle={() => (openId = openId === r.id ? null : r.id)} />
        {/each}
      </ol>
    </div>
  </main>
{/if}

<footer class="foot muted">
  {#if data}<p>Weather data by Open-Meteo.com (CC BY 4.0). Avalanche bulletins by Météo-France. Resort reports via skiradar.fr and open-piste. <a href="#/status">Sources and data status</a></p>{/if}
</footer>

<style>
  .top {
    position: sticky;
    top: 0;
    z-index: 5;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    padding: calc(0.5rem + env(safe-area-inset-top)) var(--gap) 0.5rem;
    background: #0b2239;
    color: #fff;
    border-bottom: 1px solid var(--hairline);
  }
  .brand {
    color: inherit;
    text-decoration: none;
    font-weight: 800;
    font-size: 1.2rem;
  }
  .updated {
    color: inherit;
    font-size: 0.85rem;
    text-decoration: none;
    min-height: var(--tap);
    display: inline-flex;
    align-items: center;
  }
  .updated.stale-amber,
  .updated.stale-red {
    color: #ffc773;
    font-weight: 700;
  }
  .banner {
    margin: 0;
    padding: 0.6rem var(--gap);
    background: #fff3df;
    color: #6b3a00;
    font-weight: 600;
    font-size: 0.9rem;
  }
  .days {
    display: flex;
    border-bottom: 1px solid var(--hairline);
  }
  .days button {
    flex: 1;
    min-height: var(--tap);
    background: none;
    border: 0;
    border-bottom: 3px solid transparent;
    font-weight: 650;
    cursor: pointer;
  }
  .days button[aria-pressed='true'] {
    border-bottom-color: var(--snow);
    color: var(--snow);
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
  .message {
    padding: 2rem var(--gap);
  }
  .message h1 {
    font-size: 2rem;
  }
  .foot {
    padding: 1.5rem var(--gap) calc(2rem + env(safe-area-inset-bottom));
    font-size: 0.8rem;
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
    .days {
      max-width: 30rem;
    }
  }
</style>
