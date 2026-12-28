<script lang="ts">
  /**
   * Choisir un dossier de destination dans l'arborescence : déplacer des notes
   * ou un dossier sans glisser-déposer (clavier, lecteur d'écran, trackpad).
   */
  import Dialog from './Dialog.svelte';
  import { covers, folderTree, folders } from '../stores/workspace';
  import { folderPicker } from '../stores/ui';
  import { visibleNodes, type FolderNode } from '../utils/folders';
  import { tr } from '../i18n.ts';

  const cfg = $derived($folderPicker);
  const excluded = $derived(new Set(cfg?.exclude ?? []));
  // L'arbre est toujours entièrement déplié ici : on choisit, on ne navigue pas.
  const all = $derived(visibleNodes($folderTree, new Set($folders.map((f) => f.id))));
  let listEl = $state<HTMLDivElement | null>(null);

  function close(): void {
    folderPicker.set(null);
  }
  function pick(node: FolderNode | null): void {
    const c = cfg;
    if (!c) return;
    close();
    c.onpick(node ? node.folder.id : null);
  }

  /** Flèches haut / bas : d'un dossier à l'autre. */
  function onkey(e: KeyboardEvent): void {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !listEl) return;
    const items = [...listEl.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    if (items.length === 0) return;
    e.preventDefault();
    items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length].focus();
  }
</script>

{#if cfg}
  <Dialog title={cfg.title} onclose={close} {onkey} width="26rem">
    <div class="list" bind:this={listEl} role="listbox" aria-label={tr('Folders')}>
      <button class="choice" role="option" data-autofocus aria-selected={cfg.current === null} onclick={() => pick(null)}>
        <i class="square"></i>
        <span>{cfg.rootLabel}</span>
      </button>
      {#each all as node (node.folder.id)}
        {@const blocked = excluded.has(node.folder.id)}
        <button
          class="choice"
          role="option"
          aria-selected={cfg.current === node.folder.id}
          disabled={blocked}
          title={blocked ? tr('A folder cannot be placed inside itself or one of its subfolders') : undefined}
          style:padding-left="{0.7 + node.depth * 1.25}rem"
          onclick={() => pick(node)}
        >
          <i class="square" data-cover={$covers.get(node.folder.id)}></i>
          <span>{node.folder.name}</span>
          <small>{node.total}</small>
        </button>
      {/each}
      {#if all.length === 0}
        <p class="hint none">{tr('No folders yet.')}</p>
      {/if}
    </div>
  </Dialog>
{/if}

<style>
  .list {
    margin: 0 -0.7rem;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    width: 100%;
    height: 34px;
    padding: 0 0.7rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .choice span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .choice small {
    color: var(--text-faint);
    font-size: var(--t-xs);
    font-variant-numeric: tabular-nums;
  }
  .choice:hover:not(:disabled) {
    background: var(--hover);
  }
  .choice[aria-selected='true'] {
    background: var(--accent-soft);
    font-weight: 600;
  }
  .choice:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .none {
    margin: 0.5rem 0.7rem;
  }
</style>
