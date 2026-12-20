<script>
  // Daily columns: 4px rounded tops, square at the baseline, at most 24px wide,
  // optional likely-range whiskers, values labelled only where they matter.
  let {
    items = [], // [{ key, label, value, low, high, forecast }]
    unit = '',
    color = 'var(--chart-1)',
    height = 160,
    title = '',
    labelFrom = 1, // label values at or above this
    digits = 0,
    caption = '',
  } = $props();

  let width = $state(340);
  let hover = $state(null);
  const M = { l: 30, r: 6, t: 16, b: 30 };
  const W = $derived(Math.max(200, width));
  const band = $derived((W - M.l - M.r) / Math.max(1, items.length));
  const bw = $derived(Math.min(24, band - 4));
  const max = $derived(Math.max(1, ...items.map((d) => Math.max(d.value ?? 0, d.high ?? 0))));
  const ticks = $derived.by(() => {
    const raw = max / 3;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
    const out = [];
    for (let t = 0; t <= max * 1.05; t += step) out.push(+t.toFixed(6));
    return out;
  });
  const top = $derived(Math.max(max, ticks.at(-1) ?? max));
  const y = (v) => M.t + ((top - v) * (height - M.t - M.b)) / top;
  const cx = (i) => M.l + band * (i + 0.5);
  const fmt = (v) => (v == null ? '–' : `${(+v).toFixed(digits)}${unit ? ` ${unit}` : ''}`);
  // Column with a 4px rounded top and a square base.
  function col(i, v) {
    const h = Math.max(0, y(0) - y(v));
    if (h <= 0) return '';
    const r = Math.min(4, h, bw / 2);
    const x0 = cx(i) - bw / 2;
    const x1 = x0 + bw;
    const yt = y(v);
    const yb = y(0);
    return `M${x0},${yb}V${yt + r}Q${x0},${yt} ${x0 + r},${yt}H${x1 - r}Q${x1},${yt} ${x1},${yt + r}V${yb}Z`;
  }
  const firstForecast = $derived(items.findIndex((d) => d.forecast));
  const hd = $derived(hover != null ? items[hover] : null);
</script>

<figure class="chart" bind:clientWidth={width}>
  {#if title}<figcaption>{title}</figcaption>{/if}
  <svg viewBox="0 0 {W} {height}" width={W} {height} role="img" aria-label="{title}. Use the table view for the values.">
    {#each ticks as t}
      <line class="grid" x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} />
      <text class="tick" x={M.l - 5} y={y(t) + 4} text-anchor="end">{t}</text>
    {/each}
    {#if firstForecast > 0}
      <line class="split" x1={M.l + band * firstForecast} x2={M.l + band * firstForecast} y1={M.t - 10} y2={height - M.b} />
      <text class="splitlbl" x={M.l + band * firstForecast + 4} y={M.t - 4}>forecast</text>
    {/if}
    {#each items as d, i (d.key)}
      <g
        class={['bar', { on: hover === i }]}
        role="button"
        tabindex="0"
        aria-label="{d.label}: {fmt(d.value)}{d.high != null ? `, likely ${fmt(d.low)} to ${fmt(d.high)}` : ''}"
        onpointerenter={() => (hover = i)}
        onpointerdown={() => (hover = i)}
        onpointerleave={() => (hover = null)}
        onfocus={() => (hover = i)}
        onblur={() => (hover = null)}
      >
        <rect class="hitbox" x={cx(i) - band / 2} y={M.t} width={band} height={height - M.t - M.b} />
        {#if d.value}<path d={col(i, d.value)} fill={color} opacity={d.forecast ? 0.85 : 1} />{/if}
        {#if d.high != null && d.high > (d.low ?? 0)}
          <line class="whisk" x1={cx(i)} x2={cx(i)} y1={y(d.low ?? 0)} y2={y(d.high)} />
          <line class="whisk" x1={cx(i) - 4} x2={cx(i) + 4} y1={y(d.high)} y2={y(d.high)} />
        {/if}
        {#if d.value >= labelFrom}
          <text class="val" x={cx(i)} y={Math.min(y(d.value), d.high != null ? y(d.high) : Infinity) - 4} text-anchor="middle">{Math.round(d.value)}</text>
        {/if}
        <text class="xl" x={cx(i)} y={height - 17} text-anchor="middle">{d.label.split(' ')[0].slice(0, 2)}</text>
        <text class="xl" x={cx(i)} y={height - 5} text-anchor="middle">{d.label.split(' ')[1] ?? ''}</text>
      </g>
    {/each}
  </svg>
  {#if hd}
    <div class="tip" style="left: {Math.min(Math.max(cx(hover), 70), W - 70)}px">
      <div class="when">{hd.label}{hd.forecast ? ' (forecast)' : ''}</div>
      <b>{fmt(hd.value)}</b>{#if hd.high != null}<div class="muted">likely {fmt(hd.low)} to {fmt(hd.high)}</div>{/if}
    </div>
  {/if}
  {#if caption}<p class="cap muted">{caption}</p>{/if}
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
  }
  .grid {
    stroke: var(--hairline);
  }
  .tick,
  .xl {
    font-size: 10px;
    fill: var(--muted);
  }
  .val {
    font-size: 10px;
    font-weight: 700;
    fill: var(--ink);
  }
  .split {
    stroke: var(--ink);
    stroke-width: 1;
  }
  .splitlbl {
    font-size: 10px;
    font-weight: 600;
    fill: var(--ink);
  }
  .whisk {
    stroke: var(--ink);
    stroke-width: 1.5;
  }
  .hitbox {
    fill: transparent;
  }
  .bar {
    cursor: pointer;
    outline: none;
  }
  .bar.on path {
    filter: brightness(1.15);
  }
  .bar:focus-visible .hitbox {
    stroke: var(--snow);
    stroke-width: 2;
  }
  .tip {
    position: absolute;
    top: 1.4rem;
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
  .cap {
    font-size: 0.78rem;
    margin-top: 0.2rem;
  }
</style>
