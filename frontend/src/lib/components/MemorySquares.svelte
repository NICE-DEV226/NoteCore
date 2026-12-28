<script lang="ts">
  /**
   * Un carré par carte : plein quand on s'en souvient, il rapetisse avec
   * l'oubli ; vide tant que la carte n'a pas été apprise. Le dessin prend la
   * couleur du texte qui l'entoure et la place que lui laisse son parent.
   * Il double toujours une valeur écrite : il est donc masqué aux lecteurs d'écran.
   */
  import { drawSquares, fitGrid, group } from '../utils/memory';

  interface Props {
    values: Array<number | null>;
  }
  let { values }: Props = $props();

  let width = $state(0);
  let height = $state(0);
  const grid = $derived(fitGrid(values.length, width, height));
  const paths = $derived(drawSquares(group(values, grid.per), grid));
</script>

<div class="squares" aria-hidden="true" bind:clientWidth={width} bind:clientHeight={height}>
  {#if width > 0 && height > 0}
    <svg {width} {height}>
      <path class="fresh" d={paths.fresh} />
      <path d={paths.known} />
    </svg>
  {/if}
</div>

<style>
  .squares {
    position: relative;
    min-width: 0;
    min-height: 0;
  }
  svg {
    position: absolute;
    inset: 0;
    fill: currentColor;
  }
  .fresh {
    fill: none;
    stroke: currentColor;
    stroke-opacity: 0.6;
  }
</style>
