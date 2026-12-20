<script>
  // Map of the resorts, each a square showing its score for the chosen day,
  // coloured on one blue scale (light = low, dark = high). Leaflet loads only here.
  import { onMount } from 'svelte';
  import DayStrip from './DayStrip.svelte';
  import { prefs } from '../lib/prefs.svelte.js';
  import { filteredIds, firstUsable, parisToday } from '../lib/rank.js';
  import { dayLong, relativeDay, cm } from '../lib/format.js';

  let { data, now } = $props();

  // Sequential scale: one hue, light to dark. Text colour by luminance.
  const BINS = [
    { min: 80, fill: '#0b4a9c', text: '#fff', label: '80+' },
    { min: 70, fill: '#2a6fc4', text: '#fff', label: '70–79' },
    { min: 55, fill: '#5a93d9', text: '#fff', label: '55–69' },
    { min: 40, fill: '#93bae9', text: '#0b2239', label: '40–54' },
    { min: -1, fill: '#c9dcf3', text: '#0b2239', label: 'under 40' },
  ];
  const binFor = (s) => (s == null ? { fill: '#d5dce3', text: '#4a5b6b' } : BINS.find((b) => s >= b.min));

  const start = $derived(firstUsable(data, new Date(now)));
  const today = $derived(parisToday(new Date(now)));
  let picked = $state(null);
  const idx = $derived(picked != null && picked >= start ? picked : Math.min(start + (data.dates[start] === today && new Date(now).getHours() >= 10 ? 1 : 0), data.dates.length - 1));
  const ids = $derived(filteredIds(data, prefs.filters, prefs.favourites));

  let el;
  let L = $state(null);
  let map;
  let layer;
  let loadError = $state(null);

  onMount(() => {
    let alive = true;
    (async () => {
      try {
        const mod = await import('leaflet');
        await import('leaflet/dist/leaflet.css');
        if (!alive) return;
        const Leaflet = mod.default ?? mod;
        map = Leaflet.map(el, { zoomSnap: 0.5 });
        Leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 15,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map);
        layer = Leaflet.layerGroup().addTo(map);
        map.fitBounds(data.resorts.map((r) => [r.location.lat, r.location.lon]), { padding: [24, 24] });
        L = Leaflet;
      } catch (e) {
        loadError = e.message;
      }
    })();
    return () => {
      alive = false;
      map?.remove();
    };
  });

  // Popup content built with DOM nodes and textContent (names come from data feeds).
  function popup(r, sc) {
    const box = document.createElement('div');
    box.className = 'pop';
    const h = document.createElement('strong');
    h.textContent = r.name;
    const p = document.createElement('div');
    const d = r.days[idx];
    p.textContent = sc.score != null
      ? `Score ${sc.score}. ${cm(d.summit?.windows?.overnight)} cm overnight, gusts ${sc.components.wind?.value ?? '–'} km/h, risk ${sc.components.avalanche?.value ?? '–'}.`
      : `No score${sc.closed ? `: ${sc.closed}` : ''}.`;
    const a = document.createElement('a');
    a.href = `#/resort/${encodeURIComponent(r.id)}/${data.dates[idx]}`;
    a.textContent = 'Full conditions and charts';
    box.append(h, p, a);
    return box;
  }

  $effect(() => {
    if (!L || !layer) return;
    const day = idx;
    const keep = ids;
    layer.clearLayers();
    const list = data.resorts.filter((r) => !keep || keep.includes(r.id));
    // Draw low scores first so the best sit on top.
    list.sort((a, b) => (a.scores[day].score ?? -1) - (b.scores[day].score ?? -1));
    for (const r of list) {
      const sc = r.scores[day];
      const b = binFor(sc.score);
      const fav = prefs.favourites.includes(r.id);
      const icon = L.divIcon({
        className: '',
        html: `<span class="mk${fav ? ' fav' : ''}" style="background:${b.fill};color:${b.text}">${sc.score ?? '–'}</span>`,
        iconSize: [26, 20],
        iconAnchor: [13, 10],
      });
      L.marker([r.location.lat, r.location.lon], { icon, title: r.name, keyboard: true }).bindPopup(popup(r, sc)).addTo(layer);
    }
  });
</script>

<DayStrip {data} {start} selected={idx} {ids} onPick={(i) => (picked = i)} />

<section class="mapwrap">
  <h1 class="sr">Map of resorts, {dayLong(data.dates[idx])}</h1>
  <div class="bar">
    <p><b>{relativeDay(data.dates[idx], today)}</b> <span class="muted">{dayLong(data.dates[idx])}</span>{ids ? `, ${ids.length} matching resorts` : ''}</p>
    <ul class="legend" aria-label="Score colours">
      {#each BINS as b}<li><span style="background:{b.fill}"></span>{b.label}</li>{/each}
      <li><span style="background:#d5dce3"></span>no score</li>
    </ul>
  </div>
  {#if loadError}<p class="stale-red">The map could not be loaded ({loadError}).</p>{/if}
  <div class="map" bind:this={el}></div>
  <p class="muted note">Squares show the score for that day. Tap one for details. Your filters apply here too.</p>
</section>

<style>
  .mapwrap {
    padding: 0 0 1rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.4rem 1rem;
    padding: 0.6rem var(--gap);
    font-size: 0.9rem;
  }
  .legend {
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 0.8rem;
    margin: 0;
    padding: 0;
    font-size: 0.78rem;
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }
  .legend span {
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 2px;
  }
  .map {
    height: min(70dvh, 640px);
    min-height: 360px;
    border-top: 1px solid var(--hairline);
    border-bottom: 1px solid var(--hairline);
  }
  .note {
    padding: 0.5rem var(--gap);
    font-size: 0.8rem;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  :global(.mk) {
    display: grid;
    place-items: center;
    width: 26px;
    height: 20px;
    border-radius: 3px;
    font: 750 12px/1 var(--font);
    font-stretch: var(--narrow);
    box-shadow: 0 0 0 2px #fff;
  }
  :global(.mk.fav) {
    box-shadow: 0 0 0 2px #fff, 0 0 0 4px #0b2239;
  }
  :global(.pop) {
    display: grid;
    gap: 0.3rem;
    font: 14px/1.35 var(--font);
  }
  :global(.pop strong) {
    font-size: 16px;
  }
</style>
