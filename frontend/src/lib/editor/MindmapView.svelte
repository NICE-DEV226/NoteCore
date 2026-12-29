<script lang="ts">
  /**
   * La note en schéma : intertitres et listes, dessinés en arbre (mindmap.ts).
   * Lecture seule : la note s'écrit dans l'éditeur.
   */
  import { drawMap, GAP_X, LINE, PAD_X, PAD_Y, readMap } from './mindmap';
  import Icon from '../components/Icon.svelte';
  import { tr } from '../i18n.ts';

  let { content, title }: { content: string; title: string } = $props();

  const map = $derived(drawMap(readMap(content, title)));

  // Pan + zoom : viewBox piloté à la souris, boutons pour zoomer.
  let view = $state({ x: 0, y: 0, w: 800, h: 600 });
  let dragging = false;
  let last = { x: 0, y: 0 };
  let svgEl = $state<SVGSVGElement | null>(null);

  const MARGIN = 32;
  /** Hauteur des boutons, en bas : aucune case ne se cache dessous. */
  const TOOLS = 56;

  /** Montre toute la carte, sans grossir une petite ni rapetisser sous `least`. */
  function fit(least = 0): void {
    const box = svgEl?.getBoundingClientRect();
    if (!box?.width || !box.height) return;
    const scale = Math.max(least, Math.min(1, box.width / (map.w + MARGIN * 2), box.height / (map.h + MARGIN * 2 + TOOLS)));
    const w = box.width / scale;
    const h = box.height / scale;
    const root = map.nodes[0];
    // Trop haute, la carte se centre sur sa racine ; trop large, elle en part.
    const y = map.h + MARGIN * 2 + TOOLS <= h ? (map.h + TOOLS - h) / 2 : root.y + root.h / 2 - h / 2;
    // Une seule écriture, sans lire `view` : l'effet qui recadre en dépendrait, et annulerait chaque geste.
    view = { x: Math.min(-MARGIN, (map.w - w) / 2), y, w, h };
  }

  $effect(() => fit(0.7));

  function onWheel(e: WheelEvent): void {
    e.preventDefault();
    const rect = svgEl?.getBoundingClientRect();
    if (!rect) return;
    const mx = view.x + ((e.clientX - rect.left) / rect.width) * view.w;
    const my = view.y + ((e.clientY - rect.top) / rect.height) * view.h;
    const factor = e.deltaY > 0 ? 1.12 : 0.89;
    const w = Math.min(30000, Math.max(120, view.w * factor));
    const h = w * (rect.height / rect.width);
    view = { x: mx - ((mx - view.x) / view.w) * w, y: my - ((my - view.y) / (view.h || 1)) * h, w, h };
  }

  function onPointerDown(e: PointerEvent): void {
    dragging = true;
    last = { x: e.clientX, y: e.clientY };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: PointerEvent): void {
    if (!dragging || !svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    view = {
      ...view,
      x: view.x - ((e.clientX - last.x) / rect.width) * view.w,
      y: view.y - ((e.clientY - last.y) / rect.height) * view.h
    };
    last = { x: e.clientX, y: e.clientY };
  }
  function onPointerUp(): void { dragging = false; }

  function zoomBy(factor: number): void {
    const w = Math.min(30000, Math.max(120, view.w * factor));
    const cx = view.x + view.w / 2;
    const cy = view.y + view.h / 2;
    view = { x: cx - w / 2, y: cy - (w * view.h) / view.w / 2, w, h: (w * view.h) / view.w };
  }
</script>

<div class="mindmap">
  {#if map.nodes.length === 1}
    <div class="empty">
      <Icon name="mindmap" size={30} />
      <p>{tr('The map is drawn from the headings and lists of the note.')}</p>
      <p class="sub">{tr('Write a list in the note: each indented bullet becomes a branch.')}</p>
    </div>
  {:else}
    <svg
      bind:this={svgEl}
      class="canvas"
      viewBox="{view.x} {view.y} {view.w} {view.h}"
      role="img"
      aria-label={tr('Mind map of the note')}
      onwheel={onWheel}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
    >
      {#each map.edges as { from, to }, i (i)}
        {@const x = from.x + from.w}
        {@const y1 = from.y + from.h / 2}
        {@const y2 = to.y + to.h / 2}
        <path class="edge" d="M {x} {y1} C {to.x - GAP_X / 2} {y1}, {to.x - GAP_X / 2} {y2}, {to.x} {y2}" />
      {/each}
      {#each map.nodes as n, i (i)}
        <g class="node" class:root={n.depth === 0} class:done={n.done === true}>
          <title>{n.text}</title>
          <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="8" />
          <text>
            {#each n.lines as line, l (l)}<tspan x={n.x + PAD_X} y={n.y + PAD_Y + LINE * (l + 0.75)}>{line}</tspan>{/each}
          </text>
        </g>
      {/each}
    </svg>
    <div class="tools">
      <button onclick={() => zoomBy(1.25)} aria-label={tr('Zoom out')} title={tr('Zoom out')}><Icon name="zoom-out" size={14} /></button>
      <button onclick={() => fit()} aria-label={tr('Fit')} title={tr('Fit the map')}><Icon name="focus" size={14} /></button>
      <button onclick={() => zoomBy(0.8)} aria-label={tr('Zoom in')} title={tr('Zoom in')}><Icon name="zoom-in" size={14} /></button>
    </div>
    <p class="hint">{tr('Wheel: zoom · drag: move')}</p>
  {/if}
</div>

<style>
  .mindmap {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .canvas {
    flex: 1;
    width: 100%;
    height: 100%;
    cursor: grab;
    /* Glisser déplace la carte ; sans cela, WebKit sélectionne le texte. */
    -webkit-user-select: none;
    user-select: none;
    touch-action: none;
    background:
      radial-gradient(circle, var(--border) 1px, transparent 1px);
    background-size: 24px 24px;
  }
  .canvas:active { cursor: grabbing; }
  .edge {
    fill: none;
    stroke: var(--border-strong, var(--border));
    stroke-width: 1.5;
  }
  .node rect {
    fill: var(--surface);
    stroke: var(--border);
    stroke-width: 1;
  }
  .node text {
    fill: var(--text);
    font-family: inherit;
    font-size: 13px;
  }
  .node.done text {
    fill: var(--text-faint);
    text-decoration: line-through;
  }
  .node.root rect {
    fill: var(--accent);
    stroke: var(--accent);
  }
  .node.root text {
    fill: var(--on-accent);
    font-weight: 600;
  }
  .tools {
    position: absolute;
    right: 1rem;
    bottom: 2.2rem;
    display: flex;
    gap: 0.3rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.25rem;
    box-shadow: var(--shadow, 0 2px 8px rgb(0 0 0 / 0.12));
  }
  .tools button {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--text);
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    display: grid;
    place-items: center;
  }
  .tools button:hover { background: var(--hover); }
  .hint {
    position: absolute;
    left: 50%;
    bottom: 0.6rem;
    transform: translateX(-50%);
    margin: 0;
    font-size: 0.72rem;
    color: var(--text-faint);
    pointer-events: none;
  }
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    color: var(--text-faint);
    text-align: center;
    padding: 2rem;
  }
  .empty .sub { font-size: 0.8rem; }
</style>
