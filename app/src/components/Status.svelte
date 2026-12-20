<script>
  // Data health: every source, when it last worked, and when the Météo-France key expires.
  import { ago, staleness, dayShort, clock } from '../lib/format.js';
  let { data } = $props();

  const NAMES = {
    forecast: ['Weather forecast', 'Open-Meteo: Météo-France AROME/ARPEGE, ECMWF, ICON'],
    ensemble: ['Forecast confidence', 'ECMWF ensemble, 51 members'],
    avalanche: ['Avalanche bulletins', 'Météo-France'],
    skiradar: ['Lifts and resort snow', 'skiradar.fr'],
    openpiste: ['Lifts (second source)', 'open-piste'],
    holidays: ['School holidays', 'Ministère de l’Éducation nationale'],
  };
  const LIMITS = $derived({
    forecast: data.staleHours?.forecast,
    ensemble: { amber: 24, red: 48 },
    avalanche: data.staleHours?.avalanche,
    skiradar: data.staleHours?.lifts,
    openpiste: data.staleHours?.lifts,
    holidays: { amber: 24 * 10, red: 24 * 30 },
  });
  const rows = $derived(
    Object.entries(data.sources).map(([k, src]) => ({ k, src, state: !src.ok && !src.reused ? (src.lastSuccessAt ? 'failed' : 'missing') : 'ok' })),
  );
  const keyDays = $derived(data.avalancheKeyExpires ? Math.floor((new Date(data.avalancheKeyExpires) - Date.now()) / 86_400_000) : null);
  const datasetAge = $derived(staleness(data.generatedAt, { amber: data.staleHours?.whole_dataset_banner ?? 6, red: 24 }));
</script>

<section class="status">
  <h1 class="narrow">Data status</h1>
  <p class="lead stale-{datasetAge}">Last update {ago(data.generatedAt)} ({dayShort(data.generatedAt.slice(0, 10))} {clock(data.generatedAt)}).</p>

  <ul class="sources">
    {#each rows as { k, src, state } (k)}
      <li>
        <span class="dot {state === 'ok' ? 'stale-' + staleness(src.lastSuccessAt ?? src.fetchedAt, LIMITS[k]) : 'bad'}" aria-hidden="true"></span>
        <div>
          <p class="name">{NAMES[k]?.[0] ?? k} <span class="muted">{NAMES[k]?.[1] ?? ''}</span></p>
          {#if state === 'ok'}
            <p class="muted">Working. Last success {ago(src.lastSuccessAt ?? src.fetchedAt)}{src.reused ? ' (nothing new to download since)' : ''}.</p>
          {:else if state === 'failed'}
            <p class="stale-red">Last download failed. Showing data from {ago(src.lastSuccessAt)}.</p>
            <p class="err muted">{src.error}</p>
          {:else}
            <p class="stale-red">No data yet: {src.error}</p>
          {/if}
        </div>
      </li>
    {/each}
  </ul>

  <h2>Météo-France key</h2>
  {#if keyDays == null}
    <p class="stale-red">No key, or its expiry date could not be read. Avalanche levels will be missing.</p>
  {:else}
    <p class={keyDays < 0 ? 'stale-red' : keyDays < 30 ? 'stale-amber' : ''}>
      {keyDays < 0 ? 'Expired' : 'Valid until'} {new Date(data.avalancheKeyExpires).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}{keyDays >= 0 ? ` (${keyDays} days left)` : ''}.
    </p>
    <p class="muted small">To renew: create a new API key on portail-api.meteofrance.fr, then replace the METEOFRANCE_API_KEY secret in the GitHub repository (Settings, Secrets and variables, Actions).</p>
  {/if}

  <h2>Sources and licences</h2>
  <ul class="small muted credits">
    {#each data.attribution as a}<li>{a}</li>{/each}
  </ul>
</section>

<style>
  .status {
    padding: 1.1rem var(--gap) 2rem;
    max-width: 44rem;
  }
  h1 {
    font-size: 2.4rem;
    font-weight: 800;
    line-height: 1;
  }
  h2 {
    font-size: 1.05rem;
    margin-top: 1.5rem;
  }
  .lead {
    margin-top: 0.5rem;
    font-weight: 600;
  }
  .sources {
    list-style: none;
    padding: 0;
    margin: 1rem 0 0;
  }
  .sources li {
    display: grid;
    grid-template-columns: 1rem 1fr;
    gap: 0.6rem;
    padding: 0.6rem 0;
    border-top: 1px solid var(--hairline);
  }
  .dot {
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    margin-top: 0.35rem;
    background: #2e9e4f;
  }
  .dot.stale-amber {
    background: var(--amber);
  }
  .dot.stale-red,
  .dot.bad {
    background: var(--red);
  }
  .name {
    font-weight: 650;
  }
  .err {
    font-size: 0.78rem;
    overflow-wrap: anywhere;
  }
  .small {
    font-size: 0.85rem;
  }
  .credits {
    padding-left: 1.1rem;
  }
</style>
