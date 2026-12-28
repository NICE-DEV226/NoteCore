<script lang="ts">
  /**
   * Boîte de dialogue de toute l'interface : titre, bouton de fermeture,
   * contenu qui défile, actions en bas. Clavier et focus : utils/modal.ts.
   * L'élément à activer d'abord porte `data-autofocus`.
   */
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import { modal } from '../utils/modal';
  import { tr } from '../i18n.ts';

  let {
    title,
    onclose,
    onkey,
    width = '34rem',
    describedby,
    children,
    footer
  }: {
    title: string;
    onclose: () => void;
    onkey?: (event: KeyboardEvent) => void;
    width?: string;
    describedby?: string;
    children: Snippet;
    footer?: Snippet;
  } = $props();

  const uid = $props.id();
  const behave = modal(() => onclose(), (e) => onkey?.(e));
</script>

<!-- À l'appui, pas au clic : sélectionner un texte en débordant de la boîte ne la ferme pas. -->
<div class="overlay" role="presentation" onmousedown={(e) => e.target === e.currentTarget && onclose()}>
  <div
    class="dialog"
    style:--dialog-w={width}
    role="dialog"
    aria-modal="true"
    aria-labelledby={uid}
    aria-describedby={describedby}
    tabindex="-1"
    {@attach behave}
  >
    <header>
      <h2 id={uid}>{title}</h2>
      <button class="icon-btn" title={tr('Close (Esc)')} aria-label={tr('Close')} onclick={onclose}><Icon name="x" size={16} /></button>
    </header>
    <div class="body">{@render children()}</div>
    {#if footer}<footer>{@render footer()}</footer>{/if}
  </div>
</div>

<style>
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 1rem 0.75rem 1.4rem;
  }
  h2 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 1.25rem;
    font-weight: 650;
    letter-spacing: -0.015em;
    line-height: 1.25;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 1.4rem 1.4rem;
  }
  footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.8rem 1.4rem;
    border-top: 1px solid var(--border);
  }
</style>
