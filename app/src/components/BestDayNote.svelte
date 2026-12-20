<script>
  // "Friday looks better…" above the pick, or a quiet line saying this is the best day nearby.
  import { relativeDay, dayShort } from '../lib/format.js';
  let { best, today, onGo } = $props();
</script>

{#if best?.better}
  <aside class="note strong" aria-live="polite">
    <p>{best.better.note}</p>
    <button type="button" onclick={() => onGo(best.better.date)}>Show {relativeDay(best.better.date, today)}</button>
  </aside>
{:else if best?.maybe}
  <aside class="note soft" aria-live="polite">
    <p>{best.maybe.note}</p>
    <button type="button" onclick={() => onGo(best.maybe.date)}>Show {relativeDay(best.maybe.date, today)}</button>
  </aside>
{:else if best?.compared?.length}
  <p class="checked muted">
    No clearly better day nearby. Best resort {best.compared.map((c) => `${dayShort(c.date)}: ${c.topScore}`).join(', ')}, against {best.topScore} here (crowds and forecast confidence taken into account).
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
