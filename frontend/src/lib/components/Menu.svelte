<script lang="ts">
  /**
   * Menu déroulant de toute l'interface. Placé en `fixed` : il n'est jamais
   * coupé par une liste qui défile. Flèches pour parcourir, Échap pour fermer
   * et revenir au bouton ; choisir une entrée ferme le menu.
   */
  import { tick, type Snippet } from 'svelte';

  let {
    label,
    trigger,
    children,
    class: cls = 'icon-btn',
    align = 'start',
    disabled = false
  }: {
    /** Nom du bouton, pour l'infobulle et les lecteurs d'écran. */
    label: string;
    trigger: Snippet;
    children: Snippet;
    class?: string;
    align?: 'start' | 'end';
    disabled?: boolean;
  } = $props();

  let open = $state(false);
  let button = $state<HTMLButtonElement | null>(null);
  let panel = $state<HTMLDivElement | null>(null);
  let pos = $state('');

  const items = (): HTMLElement[] => [...(panel?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];

  async function show(): Promise<void> {
    open = true;
    pos = 'visibility:hidden';
    await tick();
    if (!button || !panel) return;
    const b = button.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = panel;
    const left = align === 'end' ? b.right - w : b.left;
    const below = b.bottom + 4 + h <= window.innerHeight - 8;
    pos = `left:${Math.max(8, Math.min(left, window.innerWidth - w - 8))}px;top:${below ? b.bottom + 4 : Math.max(8, b.top - h - 4)}px`;
    await tick();
    items()[0]?.focus();
  }

  function close(refocus = false): void {
    open = false;
    if (refocus) button?.focus();
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    if (e.key === 'Tab') return close();
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + step + list.length) % list.length]?.focus();
  }
</script>

<button
  class={cls}
  bind:this={button}
  title={open ? undefined : label}
  aria-label={label}
  aria-haspopup="menu"
  aria-expanded={open}
  {disabled}
  onclick={() => (open ? close() : void show())}
>
  {@render trigger()}
</button>

{#if open}
  <div class="backdrop" role="presentation" onclick={() => close()}></div>
  <div
    class="menu"
    role="menu"
    tabindex="-1"
    aria-label={label}
    bind:this={panel}
    style={pos}
    onkeydown={onKeydown}
    onclick={(e) => (e.target as Element).closest('button') && close()}
  >
    {@render children()}
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 80;
  }
  .menu {
    position: fixed;
    z-index: 81;
    display: grid;
    gap: 1px;
    min-width: 13rem;
    max-width: 20rem;
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    box-shadow: var(--shadow-md);
    color: var(--text);
  }
  .menu :global([role^='menuitem']) {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 32px;
    padding: 0.3rem 0.6rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: var(--t-md);
    text-align: left;
    cursor: pointer;
  }
  .menu :global([role^='menuitem']:hover),
  .menu :global([role^='menuitem']:focus-visible) {
    outline: none;
    background: var(--hover);
  }
  .menu :global([role^='menuitem']:disabled) {
    opacity: 0.45;
    cursor: default;
  }
  .menu :global([role^='menuitem'] svg) {
    color: var(--text-soft);
  }
  .menu :global([role^='menuitem'].danger),
  .menu :global([role^='menuitem'].danger svg) {
    color: var(--danger);
  }
  .menu :global([role^='menuitem'] > .end) {
    margin-left: auto;
    padding-left: 1rem;
    color: var(--text-faint);
    font-size: var(--t-xs);
  }
  .menu :global(hr) {
    width: 100%;
    margin: 3px 0;
    border: none;
    border-top: 1px solid var(--border);
  }
</style>
