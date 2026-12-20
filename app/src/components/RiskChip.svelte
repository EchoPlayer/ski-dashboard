<script>
  // Avalanche level on the European danger-scale colours.
  import { RISK_NAMES } from '../lib/format.js';
  let { level = null, estimated = false, size = 'small' } = $props();
</script>

{#if level != null}
  <span
    class={['chip', size, { estimated }]}
    style="--c: var(--risk-{level}); --t: {level >= 4 ? '#fff' : '#000'}"
    title="Avalanche risk {level} ({RISK_NAMES[level]}){estimated ? ', estimated' : ''}"
    aria-label="Avalanche risk {level}, {RISK_NAMES[level]}{estimated ? ', estimated' : ''}"
  >{level}</span>
{:else}
  <span class="none" title="No avalanche bulletin">–</span>
{/if}

<style>
  .chip {
    display: inline-grid;
    place-items: center;
    min-width: 1.6em;
    height: 1.6em;
    padding: 0 0.3em;
    border-radius: 2px;
    background: var(--c);
    color: var(--t);
    font-weight: 750;
    font-stretch: var(--narrow);
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.25);
  }
  .chip.large {
    font-size: 1.3rem;
  }
  .chip.estimated {
    background: repeating-linear-gradient(135deg, var(--c) 0 4px, color-mix(in srgb, var(--c) 45%, white) 4px 8px);
  }
  .none {
    color: var(--muted);
  }
</style>
