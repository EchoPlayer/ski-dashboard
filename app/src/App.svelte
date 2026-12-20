<script>
  import { onMount } from 'svelte';
  import { loadLatest } from './lib/data.js';
  import { ago, staleness } from './lib/format.js';
  import Dashboard from './components/Dashboard.svelte';
  import Status from './components/Status.svelte';
  import ResortPage from './components/ResortPage.svelte';
  import MapView from './components/MapView.svelte';

  let data = $state(null);
  let error = $state(null);
  let route = $state(location.hash);
  let now = $state(Date.now());
  let online = $state(navigator.onLine);
  let installPrompt = $state(null);

  async function refresh() {
    try {
      data = await loadLatest();
      error = null;
    } catch (e) {
      error = e.message;
    }
    now = Date.now();
  }

  onMount(() => {
    refresh();
    const onHash = () => (route = location.hash);
    addEventListener('hashchange', onHash);
    // Fetch again when the app comes back to the foreground, and tick the "ago" labels.
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    const tick = setInterval(() => (now = Date.now()), 60_000);
    const goOnline = () => { online = true; refresh(); };
    const goOffline = () => (online = false);
    addEventListener('online', goOnline);
    addEventListener('offline', goOffline);
    // Android Chrome: offer our own "Install" button.
    const onPrompt = (e) => { e.preventDefault(); installPrompt = e; };
    addEventListener('beforeinstallprompt', onPrompt);
    addEventListener('appinstalled', () => (installPrompt = null));
    return () => {
      removeEventListener('online', goOnline);
      removeEventListener('offline', goOffline);
      removeEventListener('beforeinstallprompt', onPrompt);
      removeEventListener('hashchange', onHash);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(tick);
    };
  });

  // Routes: #/ list, #/map, #/resort/<id>[/<date>], #/status
  const parts = $derived(route.replace(/^#\/?/, '').split('/').map(decodeURIComponent));
  const page = $derived(parts[0] || 'list');
  $effect(() => {
    page;
    if (page === 'resort') scrollTo(0, 0);
  });

  const age = $derived(data ? staleness(data.generatedAt, { amber: data.staleHours?.whole_dataset_banner ?? 6, red: 24 }, now) : 'unknown');
  const failing = $derived(data ? Object.values(data.sources).filter((s) => !s.ok && !s.reused).length : 0);
</script>

<header class="top">
  <a class="brand narrow" href="#/">Where to ski</a>
  <nav class="nav" aria-label="Screens">
    <a href="#/" aria-current={page === 'list' ? 'page' : undefined}>List</a>
    <a href="#/map" aria-current={page === 'map' ? 'page' : undefined}>Map</a>
  </nav>
  {#if data}
    <a class="updated stale-{age}" href="#/status">
      <span class="lbl">Updated&nbsp;</span>{ago(data.generatedAt, now)}{failing ? `, ${failing} failing` : ''}
    </a>
  {/if}
</header>

{#if error && !data}
  <main class="message">
    <h1 class="narrow">No data to show</h1>
    <p>{error} Check your connection, then reopen the app.</p>
  </main>
{:else if !data}
  <main class="message"><p class="muted">Loading conditions…</p></main>
{:else if page === 'status'}
  <main><Status {data} /></main>
{:else if page === 'resort'}
  <main><ResortPage {data} id={parts[1]} date={parts[2] ?? null} {now} /></main>
{:else if page === 'map'}
  <main><MapView {data} {now} /></main>
{:else}
  {#if !online}
    <p class="banner">You are offline. Showing the conditions saved {ago(data.generatedAt, now)}.</p>
  {:else if age === 'red' || age === 'amber'}
    <p class="banner">This data is from {ago(data.generatedAt, now)}. The scheduled update may have stopped: see <a href="#/status">data status</a>.</p>
  {/if}
  <Dashboard {data} {now} />
{/if}

<footer class="foot muted">
  {#if installPrompt}
    <button type="button" class="install" onclick={async () => { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; }}>Install the app on this device</button>
  {/if}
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
    border-bottom: 1px solid rgb(255 255 255 / 0.08);
  }
  .brand {
    color: inherit;
    text-decoration: none;
    font-weight: 800;
    letter-spacing: -0.01em;
    font-size: 1.2rem;
    white-space: nowrap;
  }
  @media (max-width: 430px) {
    .top {
      gap: 0.4rem;
    }
    .brand {
      font-size: 1.05rem;
    }
    .lbl {
      display: none;
    }
  }
  .nav {
    display: flex;
    gap: 0.1rem;
    margin-right: auto;
    margin-left: 0.4rem;
  }
  .nav a {
    color: #c9d6e4;
    text-decoration: none;
    font-weight: 650;
    min-height: var(--tap);
    display: inline-flex;
    align-items: center;
    padding: 0 0.55rem;
  }
  .nav a[aria-current='page'] {
    color: #fff;
    box-shadow: inset 0 -3px 0 #6aa9ff;
  }
  .updated {
    color: inherit;
    white-space: nowrap;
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
  .message {
    padding: 2rem var(--gap);
  }
  .message h1 {
    font-size: 2rem;
  }
  .install {
    display: block;
    min-height: var(--tap);
    margin-bottom: 1rem;
    padding: 0 1rem;
    background: none;
    color: var(--ink);
    border: 1px solid var(--hairline);
    border-radius: 3px;
    font-weight: 600;
    cursor: pointer;
  }
  .foot {
    padding: 1.5rem var(--gap) calc(2rem + env(safe-area-inset-bottom));
    font-size: 0.8rem;
  }
</style>
