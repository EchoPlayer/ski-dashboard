<script>
  // "Friday looks better…" above the pick, or a quiet line saying this is the best day nearby.
  import { relativeDay, dayShort } from '../lib/format.js';
  // single: comparing one resort's own days (resort page), so word it for that resort.
  let { best, today, onGo, single = false } = $props();
  const dayWord = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long' });
  const singleNote = $derived.by(() => {
    const b = best?.better;
    if (!b) return '';
    return `${dayWord(b.date)} looks better here${b.reasons.length ? `: ${b.reasons.join(', ')}` : ''}. Score ${b.topScore ?? b.value} vs ${best.topScore} (forecast confidence ${b.confidence}).${b.caveats?.length ? ` Note: ${b.caveats.join(', ')}.` : ''}`;
  });
</script>

{#if best?.better}
  <aside class="note strong" aria-live="polite">
    <p>{single ? singleNote : best.better.note}</p>
    <button type="button" onclick={() => onGo(best.better.date)}>Show {relativeDay(best.better.date, today)}</button>
  </aside>
{:else if best?.maybe}
  <aside class="note soft" aria-live="polite">
    <p>{single ? `${dayWord(best.maybe.date)} may be better here (score ${best.compared.find((c) => c.date === best.maybe.date)?.topScore} vs ${best.topScore}), but its forecast is uncertain.` : best.maybe.note}</p>
    <button type="button" onclick={() => onGo(best.maybe.date)}>Show {relativeDay(best.maybe.date, today)}</button>
  </aside>
{:else if best?.compared?.length}
  <p class="checked muted">
    {#if single}
      No clearly better day nearby for this resort: {best.compared.map((c) => `${dayShort(c.date)} ${c.topScore}`).join(', ')}, against {best.topScore} (crowds and forecast confidence taken into account).
    {:else}
      No clearly better day nearby. Best resort {best.compared.map((c) => `${dayShort(c.date)}: ${c.topScore}`).join(', ')}, against {best.topScore} here (crowds and forecast confidence taken into account).
    {/if}
  </p>
{/if}

<style>
  .note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
    padding: 0.75rem var(--gap);
    border-bottom: 1px solid var(--hairline);
  }
  .note p {
    flex: 1 1 16rem;
    font-weight: 600;
  }
  .strong {
    background: var(--snow);
    color: #fff;
  }
  .soft {
    background: var(--paper);
    border-left: 4px solid var(--snow);
  }
  button {
    min-height: var(--tap);
    padding: 0 1rem;
    border-radius: 2px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }
  .strong button {
    background: #fff;
    color: var(--snow);
    border: 0;
  }
  .soft button {
    background: none;
    color: var(--snow);
    border: 2px solid var(--snow);
  }
  .checked {
    padding: 0.5rem var(--gap);
    font-size: 0.82rem;
    border-bottom: 1px solid var(--hairline);
  }
</style>
