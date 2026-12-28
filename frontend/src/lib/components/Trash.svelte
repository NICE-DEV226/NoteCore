<script lang="ts">
  /**
   * Vue « Corbeille » : notes mises de côté, jamais détruites sans
   * action explicite. Chaque note peut être restaurée (avec ses pièces
   * jointes et ses cartes de révision, telles qu'elles étaient) ou
   * détruite définitivement ; « Vider » détruit tout le contenu.
   * Les notes à la corbeille depuis plus de 30 jours sont purgées au
   * démarrage par le backend.
   */
  import Icon from './Icon.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import EmptyState from './EmptyState.svelte';
  import {
    deleteTrashedForever,
    emptyTrashAll,
    restoreTrashedNote,
    trashedNotes
  } from '../stores/workspace';
  import { formatRelative } from '../utils/format';
  import type { Note } from '../api/types';

  let pendingForever = $state<Note | null>(null);
  let pendingEmpty = $state(false);
  let busy = $state(false);

  async function restore(n: Note): Promise<void> {
    busy = true;
    try {
      await restoreTrashedNote(n.id);
    } finally {
      busy = false;
    }
  }

  async function destroy(n: Note): Promise<void> {
    pendingForever = null;
    busy = true;
    try {
      await deleteTrashedForever(n.id);
    } finally {
      busy = false;
    }
  }

  async function empty(): Promise<void> {
    pendingEmpty = false;
    busy = true;
    try {
      await emptyTrashAll();
    } finally {
      busy = false;
    }
  }
</script>

<div class="trash">
  <div class="inner">
    <header>
      <div>
        <h1>Corbeille</h1>
        <p class="sub">
          Une note supprimée reste ici 30 jours, avec ses fichiers et ses cartes, puis elle est détruite.
        </p>
      </div>
      {#if $trashedNotes.length > 0}
        <button class="btn" disabled={busy} onclick={() => (pendingEmpty = true)}>Vider la corbeille</button>
      {/if}
    </header>

    {#if $trashedNotes.length === 0}
      <EmptyState icon="trash" title="La corbeille est vide" message="Les notes que vous supprimez arrivent ici : vous avez 30 jours pour les reprendre." />
    {:else}
      <ul class="list">
        {#each $trashedNotes as n (n.id)}
          <li>
            <div class="row-main">
              <span class="title">{n.title || 'Sans titre'}</span>
              <span class="meta">
                Supprimée {n.deletedAt ? formatRelative(n.deletedAt) : ''}
                {#each n.tags ?? [] as t (t)}<span class="tag-text">{t}</span>{/each}
              </span>
            </div>
            <div class="row-actions">
              <button class="btn sm" disabled={busy} onclick={() => void restore(n)} title="Restaurer cette note avec tout ce qu'elle contient">Restaurer</button>
              <button class="icon-btn" disabled={busy} onclick={() => (pendingForever = n)} title="Détruire définitivement" aria-label={`Détruire définitivement ${n.title || 'Sans titre'}`}>
                <Icon name="trash" size={15} />
              </button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

{#if pendingForever}
  <ConfirmDialog
    title="Détruire définitivement cette note ?"
    message={`« ${pendingForever.title || 'Sans titre'} » et tout ce qu'elle contient (pièces jointes, cartes de révision) seront détruits. Cette action est irréversible.`}
    confirmLabel="Détruire"
    onconfirm={() => void destroy(pendingForever as Note)}
    oncancel={() => (pendingForever = null)}
  />
{/if}

{#if pendingEmpty}
  <ConfirmDialog
    title="Vider la corbeille ?"
    message={`${$trashedNotes.length > 1 ? `Les ${$trashedNotes.length} notes de la corbeille seront détruites` : 'La note de la corbeille sera détruite'}, avec pièces jointes et cartes de révision. Cette action est irréversible.`}
    confirmLabel="Tout détruire"
    onconfirm={() => void empty()}
    oncancel={() => (pendingEmpty = false)}
  />
{/if}

<style>
  .trash {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    background: var(--app-bg);
  }
  .inner {
    max-width: 46rem;
    margin: 0 auto;
    padding: 2.4rem 2.5rem 3rem;
  }
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.5rem;
  }
  h1 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 2rem;
    font-weight: 700;
    letter-spacing: -0.03em;
    line-height: 1.2;
  }
  .sub {
    margin: 0.4rem 0 0;
    color: var(--text-soft);
    line-height: 1.5;
  }
  .list {
    margin: 1.8rem 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 56px;
    border-top: 1px solid var(--border);
  }
  .row-main {
    min-width: 0;
    display: grid;
    gap: 0.1rem;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .meta {
    display: flex;
    gap: 0.6rem;
    color: var(--text-faint);
    font-size: var(--t-sm);
  }
  .row-actions {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    flex-shrink: 0;
  }
</style>
