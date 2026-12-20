<script>
  // Whether another day nearby is better. part='change': only when it would change the plan
  // (shown next to the answer). part='checked': only the quiet "no better day" line (shown
  // with the evidence). part='all': whichever applies.
  import { relativeDay, dayShort } from '../lib/format.js';
  // single: comparing one resort's own days (resort page), so word it for that resort.
  let { best, today, onGo, single = false, part = 'all' } = $props();
  const dayWord = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long' });
  const singleNote = $derived.by(() => {
    const b = best?.better;
    if (!b) return '';
    return `${dayWord(b.date)} looks better here${b.reasons.length ? `: ${b.reasons.join(', ')}` : ''}. Score ${b.topScore ?? b.value} against ${best.topScore} (forecast confidence ${b.confidence}).${b.caveats?.length ? ` Note: ${b.caveats.join(', ')}.` : ''}`;
  });
  const showChange = $derived(part !== 'checked');
  const showChecked = $derived(part !== 'change');
  const others = $derived(best?.compared?.map((c) => `${dayShort(c.date)}: ${c.topScore}`).join(', ') ?? '');
</script>

{#if best?.better}
  {#if showChange}
    <aside class="note strong" aria-live="polite">
      <p>{single ? singleNote : best.better.note}</p>
      <button type="button" onclick={() => onGo(best.better.date)}>Show {relativeDay(best.better.date, today)}</button>
    </aside>
  {/if}
{:else if best?.maybe}
  {#if showChange}
    <aside class="note soft" aria-live="polite">
      <p>{single ? `${dayWord(best.maybe.date)} may be better here (score ${best.compared.find((c) => c.date === best.maybe.date)?.topScore} against ${best.topScore}), but its forecast is uncertain.` : best.maybe.note}</p>
      <button type="button" onclick={() => onGo(best.maybe.date)}>Show {relativeDay(best.maybe.date, today)}</button>
    </aside>
  {/if}
{:else if best?.compared?.length && showChecked}
  <p class="checked muted">
    No clearly better day nearby{single ? ' for this resort' : ''}. {single ? 'Score' : 'Top score'} on {others}, against {best.topScore} on this day. Crowds and forecast confidence are counted.
  </p>
{/if}

<style>
  .note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1rem;
    margin-top: 0.9rem;
    padding: 0.75rem 0.9rem;
    border-radius: 3px;
  }
  .note p {
    flex: 1 1 15rem;
    font-weight: 600;
  }
  .strong {
    background: var(--snow);
    color: #fff;
  }
  .soft {
    background: var(--paper);
    box-shadow: inset 0 0 0 2px var(--snow);
  }
  button {
    min-height: var(--tap);
    padding: 0 1rem;
    border-radius: 3px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .strong button {
    background: #fff;
    color: #0b2239;
    border: 0;
  }
  .soft button {
    background: var(--snow);
    color: #fff;
    border: 0;
  }
  .checked {
    margin-top: 0.9rem;
    font-size: 0.84rem;
  }
  @media (prefers-color-scheme: dark) {
    .strong {
      color: #04121f;
    }
    .soft button {
      color: #04121f;
    }
  }
</style>
