<script lang="ts">
  /**
   * Un cahier : la couverture à la couleur de la matière, son étiquette, et les
   * carrés de mémoire de ses cartes. Un bouton s'il s'ouvre, un dessin sinon.
   */
  import MemorySquares from './MemorySquares.svelte';
  import type { Cover } from '../utils/covers';

  interface Props {
    name: string;
    cover: Cover | undefined;
    /** Sous le nom, sur l'étiquette. */
    meta?: string;
    /** En bas de la couverture. */
    foot?: string;
    values?: Array<number | null>;
    onclick?: (e: MouseEvent) => void;
  }
  let { name, cover, meta = '', foot = '', values = [], onclick }: Props = $props();
</script>

<svelte:element this={onclick ? 'button' : 'div'} class="notebook" data-cover={cover} role={onclick ? undefined : 'group'} {onclick}>
  <span class="label">
    <strong>{name}</strong>
    {#if meta}<span>{meta}</span>{/if}
  </span>
  <MemorySquares {values} />
  <span class="foot">{foot}</span>
</svelte:element>

<style>
  .notebook {
    position: relative;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) 1.2em;
    gap: 0.6rem;
    width: 100%;
    aspect-ratio: 1 / 1.06;
    padding: 0.9rem 0.8rem 0.7rem 1.4rem;
    border: none;
    border-radius: 4px 9px 9px 4px;
    background: var(--cover);
    box-shadow: var(--shadow-sm);
    color: var(--on-cover);
    font: inherit;
    text-align: left;
  }
  /* Le dos du cahier. */
  .notebook::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 0.65rem;
    border-radius: 4px 0 0 4px;
    background: oklch(0 0 0 / 0.17);
  }
  button.notebook {
    cursor: pointer;
    transition:
      transform var(--move) var(--spring),
      box-shadow var(--move) var(--ease);
  }
  button.notebook:hover {
    transform: translateY(-4px);
    box-shadow: var(--shadow-md);
  }
  button.notebook:active {
    transform: translateY(-1px);
    transition-duration: var(--quick);
  }
  /* L'étiquette collée sur la couverture : papier blanc dans les deux thèmes. */
  .label {
    display: grid;
    gap: 0.1rem;
    padding: 0.45rem 0.6rem 0.5rem;
    border-radius: 3px;
    background: oklch(0.985 0.003 250);
    color: oklch(0.44 0.022 250);
    font-size: var(--t-xs);
  }
  .label strong {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: break-word;
    hyphens: auto;
    color: oklch(0.25 0.026 250);
    font-family: var(--font-heading);
    font-size: 0.9375rem;
    font-weight: 700;
    line-height: 1.2;
  }
  .foot {
    overflow: hidden;
    font-size: var(--t-sm);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
