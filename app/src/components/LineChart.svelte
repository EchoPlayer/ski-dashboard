<script>
  // Hourly line chart: one measure, one axis. 2px lines, hairline grid, dashed
  // reference lines, a "now" marker, and a crosshair readout (pointer, touch, keyboard).
  let {
    times = [],
    series = [], // [{ key, name, color, values }]
    unit = '',
    refs = [], // [{ value, label }]
    nowLabel = null,
    height = 170,
    title = '',
    digits = 0,
  } = $props();

  let width = $state(340);
  let hover = $state(null);

  const M = { l: 38, r: 10, t: 12, b: 24 };
  const W = $derived(Math.max(200, width));
  const n = $derived(times.length);
  const x = (i) => M.l + (n > 1 ? (i * (W - M.l - M.r)) / (n - 1) : 0);

  const domain = $derived.by(() => {
    const v = series.flatMap((s) => s.values).filter((a) => a != null);
    for (const r of refs) v.push(r.value);
    if (!v.length) return [0, 1];
    let lo = Math.min(...v);
    let hi = Math.max(...v);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.08;
    return [lo - pad, hi + pad];
  });
  const ticks = $derived.by(() => {
    const [lo, hi] = domain;
    const raw = (hi - lo) / 4;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
    const out = [];
    for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) out.push(+t.toFixed(6));
    return out;
  });
  const y = (v) => M.t + ((domain[1] - v) * (height - M.t - M.b)) / (domain[1] - domain[0]);

  function path(values) {
    let d = '';
    let pen = false;
    values.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  }
  const days = $derived(times.map((t, i) => ({ t, i })).filter(({ t }) => t.endsWith('T12:00')));
  const nowI = $derived(nowLabel ? times.findIndex((t) => t >= nowLabel) : -1);
  const fmtDay = (t) => new Date(`${t.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
  const fmtTime = (t) => `${fmtDay(t)}, ${t.slice(11, 16)}`;
  const fmt = (v) => (v == null ? '–' : `${v.toFixed(digits)}${unit ? ` ${unit}` : ''}`);

  function pick(ev) {
    const rect = ev.currentTarget.getBoundingClientRect();
    const px = ((ev.clientX - rect.left) / rect.width) * W;
    hover = Math.max(0, Math.min(n - 1, Math.round(((px - M.l) / (W - M.l - M.r)) * (n - 1))));
  }
  function key(ev) {
    const step = ev.shiftKey ? 24 : 1;
    if (ev.key === 'ArrowRight') hover = Math.min(n - 1, (hover ?? nowI ?? 0) + step);
    else if (ev.key === 'ArrowLeft') hover = Math.max(0, (hover ?? nowI ?? 0) - step);
    else if (ev.key === 'Escape') hover = null;
    else return;
    ev.preventDefault();
  }
</script>

<figure class="chart" bind:clientWidth={width}>
  {#if title}<figcaption>{title}</figcaption>{/if}
  {#if series.length > 1}
    <ul class="legend">
      {#each series as s (s.key)}<li><span class="key" style="background:{s.color}"></span>{s.name}</li>{/each}
    </ul>
  {/if}
  <svg viewBox="0 0 {W} {height}" width={W} {height} role="img" aria-label="{title}. Use the table view for the values.">
    {#each ticks as t}
      <line class="grid" x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} />
      <text class="tick" x={M.l - 6} y={y(t) + 4} text-anchor="end">{t}</text>
    {/each}
    {#each days as d}
      <line class="day" x1={x(d.i - 12)} x2={x(d.i - 12)} y1={M.t} y2={height - M.b} />
      <text class="tick" x={x(d.i)} y={height - 6} text-anchor="middle">{fmtDay(d.t)}</text>
    {/each}
    {#if nowI > 0}
      <line class="now" x1={x(nowI)} x2={x(nowI)} y1={M.t} y2={height - M.b} />
      <text class="nowlbl" x={x(nowI) + 4} y={M.t + 9}>now</text>
    {/if}
    {#each refs as r}
      <line class="ref" x1={M.l} x2={W - M.r} y1={y(r.value)} y2={y(r.value)} />
      <text class="reflbl" x={W - M.r - 2} y={y(r.value) - 4} text-anchor="end">{r.label}</text>
    {/each}
    {#each series as s (s.key)}
      <path d={path(s.values)} fill="none" stroke={s.color} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
    {/each}
    {#if hover != null}
      <line class="cross" x1={x(hover)} x2={x(hover)} y1={M.t} y2={height - M.b} />
      {#each series as s (s.key)}
        {#if s.values[hover] != null}<circle cx={x(hover)} cy={y(s.values[hover])} r="4" fill={s.color} stroke="var(--paper)" stroke-width="2" />{/if}
      {/each}
    {/if}
    <rect
      class="hit"
      x={M.l}
      y={M.t}
      width={W - M.l - M.r}
      height={height - M.t - M.b}
      tabindex="0"
      role="slider"
      aria-label="Move through the hours with the arrow keys"
      aria-valuemin="0"
      aria-valuemax={n - 1}
      aria-valuenow={hover ?? 0}
      aria-valuetext={hover != null ? `${fmtTime(times[hover])}: ${series.map((s) => `${s.name} ${fmt(s.values[hover])}`).join(', ')}` : 'none'}
      onpointermove={pick}
      onpointerdown={pick}
      onpointerleave={() => (hover = null)}
      onkeydown={key}
      onblur={() => (hover = null)}
    />
  </svg>
  {#if hover != null}
    <div class="tip" style="left: {Math.min(Math.max(x(hover), 70), W - 70)}px">
      <div class="when">{fmtTime(times[hover])}</div>
      {#each series as s (s.key)}
        <div class="row"><span class="lk" style="background:{s.color}"></span><b>{fmt(s.values[hover])}</b> <span class="muted">{s.name}</span></div>
      {/each}
    </div>
  {/if}
</figure>

<style>
  .chart {
    position: relative;
    margin: 0;
  }
  figcaption {
    font-weight: 700;
    font-size: 0.95rem;
    margin-bottom: 0.2rem;
  }
  svg {
    display: block;
    overflow: visible;
    touch-action: pan-y;
  }
  .grid,
  .day {
    stroke: var(--hairline);
    stroke-width: 1;
  }
  .tick {
    font-size: 10px;
    fill: var(--muted);
  }
  .ref {
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-dasharray: 6 4;
  }
  .reflbl {
    font-size: 10px;
    fill: var(--muted);
    paint-order: stroke;
    stroke: var(--paper);
    stroke-width: 3px;
  }
  .now {
    stroke: var(--ink);
    stroke-width: 1;
  }
  .nowlbl {
    font-size: 10px;
    fill: var(--ink);
    font-weight: 600;
  }
  .cross {
    stroke: var(--ink);
    stroke-width: 1;
  }
  .hit {
    fill: transparent;
    cursor: crosshair;
  }
  .hit:focus-visible {
    outline: none;
    stroke: var(--snow);
    stroke-width: 2;
  }
  .legend {
    list-style: none;
    display: flex;
    gap: 1rem;
    margin: 0 0 0.2rem;
    padding: 0;
    font-size: 0.8rem;
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }
  .key,
  .lk {
    width: 14px;
    height: 2px;
    display: inline-block;
  }
  .tip {
    position: absolute;
    top: 1.6rem;
    transform: translateX(-50%);
    background: var(--paper);
    border: 1px solid var(--hairline);
    padding: 0.3rem 0.5rem;
    font-size: 0.8rem;
    pointer-events: none;
    white-space: nowrap;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.12);
  }
  .tip .when {
    color: var(--muted);
    font-size: 0.75rem;
  }
  .tip .row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }
</style>
