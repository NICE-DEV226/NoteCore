<script lang="ts">
  /**
   * Curseur du temps : avancer jusqu'à une date et voir ce qu'il en
   * restera si on ne révise pas d'ici là. Tout est calculé ici, à partir des
   * réponses déjà données ; rien n'est planifié ni modifié.
   */
  import { DAY, HORIZONS, outlook, recall } from '../utils/memory';
  import type { MemoryMap } from '../api/types';
  import { locale, tr, trn } from '../i18n.ts';

  interface Props {
    map: MemoryMap;
    /** Nombre de jours dans le futur. */
    days: number;
    now: number;
  }
  let { map, days = $bindable(), now }: Props = $props();

  const MARKS: Array<{ days: number; label: string }> = [
    { days: 0, label: tr('Today') },
    { days: 14, label: tr('2 weeks') },
    { days: 30, label: tr('1 month') },
    { days: 90, label: tr('3 months') }
  ];
  const last = HORIZONS.length - 1;

  const state = $derived(outlook(map.cards.map((c) => recall(map, c, now + days * DAY))));
  const percent = $derived(Math.round(state.average * 100));
  const date = $derived(
    new Date(now + days * DAY).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  );
</script>

<div class="timeline">
  <p class="reading" id="timeline-reading">
    <strong>{tr('{n}%', { n: percent })}</strong>
    <span>
      <b>{days === 0 ? tr('Today') : trn(days, '{date}, in {n} day', '{date}, in {n} days', { date: date.charAt(0).toUpperCase() + date.slice(1) })}</b>
      {#if days === 0}
        {trn(state.learned, 'remembered, out of {n} card learned', 'remembered, out of {n} cards learned')}
      {:else}
        {tr('remembered if you don’t review until then')}
      {/if}
    </span>
  </p>
  <div class="control">
    <input
      type="range"
      min="0"
      max={last}
      step="1"
      aria-label={tr('Move forward in time')}
      aria-describedby="timeline-reading"
      aria-valuetext={days === 0 ? tr('Today, {n}%', { n: percent }) : `${date}, ${percent} %`}
      style:--at="{(100 * HORIZONS.indexOf(days)) / last}%"
      bind:value={() => HORIZONS.indexOf(days), (i) => (days = HORIZONS[i])}
    />
    <div class="marks">
      {#each MARKS as m (m.days)}
        <button
          aria-pressed={days === m.days}
          style:left="{(100 * HORIZONS.indexOf(m.days)) / last}%"
          onclick={() => (days = m.days)}>{m.label}</button
        >
      {/each}
    </div>
  </div>
</div>

<style>
  .timeline {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(16rem, 26rem);
    align-items: center;
    gap: 0.75rem 2rem;
  }
  .reading {
    display: flex;
    align-items: center;
    gap: 0.9rem;
    margin: 0;
    color: var(--text-soft);
    line-height: 1.4;
  }
  /* Deux lignes fixes : le texte change, rien ne bouge autour. */
  b {
    display: block;
    color: var(--text);
    font-weight: 600;
  }
  strong {
    flex-shrink: 0;
    min-width: 2.5em;
    color: var(--text);
    font-family: var(--font-heading);
    font-size: 2rem;
    line-height: 1;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
  }
  .control {
    /* La poignée fait 16 px : les repères suivent son centre, pas le bord. */
    --thumb: 16px;
    min-width: 0;
  }
  input {
    display: block;
    width: 100%;
    height: 24px;
    margin: 0;
    appearance: none;
    background: transparent;
    cursor: pointer;
  }
  input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--accent) var(--at), var(--border) var(--at));
  }
  input::-webkit-slider-thumb {
    appearance: none;
    width: var(--thumb);
    height: var(--thumb);
    margin-top: -6px;
    border: none;
    border-radius: 4px;
    background: var(--accent);
  }
  input:focus-visible {
    outline: none;
  }
  input:focus-visible::-webkit-slider-thumb {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .marks {
    position: relative;
    height: 1.5rem;
    margin: 0 calc(var(--thumb) / 2);
  }
  .marks button {
    position: absolute;
    top: 0;
    padding: 0.15rem 0.3rem;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: var(--t-sm);
    white-space: nowrap;
    transform: translateX(-50%);
    cursor: pointer;
  }
  .marks button:first-child {
    transform: translateX(calc(var(--thumb) / -2 - 0.3rem));
  }
  .marks button:last-child {
    transform: translateX(calc(-100% + var(--thumb) / 2 + 0.3rem));
  }
  .marks button:hover {
    color: var(--text);
    background: var(--hover);
  }
  .marks button[aria-pressed='true'] {
    color: var(--text);
    font-weight: 600;
  }

  @container (max-width: 46rem) {
    .timeline {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
