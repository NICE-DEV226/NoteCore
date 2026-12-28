<script lang="ts">
  /** Ce dont on se souvient, dossier par dossier : un carré par carte, et la valeur en toutes lettres. */
  import MemorySquares from './MemorySquares.svelte';
  import type { Cover } from '../utils/covers';

  interface Props {
    rows: Array<{ id: string; name: string; cover: Cover | undefined; values: Array<number | null>; text: string }>;
  }
  let { rows }: Props = $props();
</script>

<ul>
  {#each rows as r (r.id)}
    <li>
      <span class="name"><i class="square" data-cover={r.cover}></i><span>{r.name}</span></span>
      <MemorySquares values={r.values} />
      <span class="value">{r.text}</span>
    </li>
  {/each}
</ul>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    text-align: left;
  }
  li {
    display: grid;
    grid-template-columns: minmax(7rem, 1fr) minmax(0, 2.4fr) 8.5rem;
    align-items: center;
    gap: 1.25rem;
    padding: 0.55rem 0;
    border-top: 1px solid var(--border);
    /* La grille des carrés prend cette couleur : la même pour tous les dossiers. */
    color: var(--accent-text);
  }
  li > :global(.squares) {
    height: 1.5rem;
  }
  .name {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
    color: var(--text);
  }
  .name span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .value {
    color: var(--text-soft);
    font-size: var(--t-sm);
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
</style>
