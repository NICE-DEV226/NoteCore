<script lang="ts">
  /**
   * Historique des versions d'une note : chaque état sauvegardé est
   * listé (date, titre, taille) ; cliquer prévisualise le contenu,
   * « Restaurer » rétablit cet état — réversible, car l'état courant
   * devient lui-même une version.
   */
  import { onMount } from 'svelte';
  import Dialog from './Dialog.svelte';
  import MarkdownPreview from '../editor/MarkdownPreview.svelte';
  import { api } from '../api/client';
  import { flushSave, trackTitle } from '../stores/workspace';
  import { formatRelative } from '../utils/format';
  import type { Note, NoteVersion, NoteVersionInfo } from '../api/types';
  import { locale, tr } from '../i18n.ts';

  let {
    noteId,
    onclose,
    onrestored
  }: {
    noteId: string;
    onclose: () => void;
    onrestored: (note: Note) => void;
  } = $props();

  let versions = $state<NoteVersionInfo[]>([]);
  let selected = $state<NoteVersion | null>(null);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state('');

  async function pick(v: NoteVersionInfo): Promise<void> {
    if (selected?.id === v.id) {
      selected = null;
      return;
    }
    try {
      selected = await api.getNoteVersion(v.id);
    } catch {
      selected = null;
    }
  }

  async function restore(): Promise<void> {
    if (!selected) return;
    busy = true;
    error = '';
    try {
      // Une saisie encore en file serait écrite par-dessus la version rétablie.
      if (!(await flushSave())) {
        error = tr('Some changes could not be saved: the version was not restored.');
        return;
      }
      trackTitle(noteId);
      const note = await api.restoreNoteVersion(noteId, selected.id);
      onrestored(note);
      onclose();
    } catch (e) {
      error = e instanceof Error ? e.message : tr('The version could not be restored.');
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    void api.listNoteVersions(noteId)
      .then((v) => (versions = v))
      .catch((e) => (error = e instanceof Error ? e.message : tr('This version cannot be read.')))
      .finally(() => (loading = false));
  });
</script>

<Dialog title={tr('Note history')} {onclose} width="56rem">
  {#if loading}
    <p class="hint">{tr('Loading…')}</p>
  {:else if versions.length === 0}
    <p class="hint">{tr('No versions yet: every saved change to this note will be kept here.')}</p>
  {:else}
    <div class="cols">
      <ul class="list">
        {#each versions as v (v.id)}
          <li>
            <button class="item" aria-pressed={selected?.id === v.id} onclick={() => void pick(v)}>
              <strong>{formatRelative(v.createdAt)}</strong>
              <span>{v.title || tr('Untitled')}</span>
              <small>{tr('{n} characters', { n: v.chars.toLocaleString(locale) })}</small>
            </button>
          </li>
        {/each}
      </ul>
      <div class="preview">
        {#if selected}
          <MarkdownPreview content={selected.content} />
        {:else}
          <p class="hint">{tr('Choose a version to read it again.')}</p>
        {/if}
      </div>
    </div>
  {/if}
  {#if error}<p class="message error" role="alert">{error}</p>{/if}

  {#snippet footer()}
    <p class="hint foot">{tr('The current version stays in the history: you can come back to it.')}</p>
    <button class="btn" onclick={onclose}>{tr('Close')}</button>
    <button class="btn primary" disabled={busy || !selected} onclick={() => void restore()}>{tr('Restore this version')}</button>
  {/snippet}
</Dialog>

<style>
  .cols {
    display: grid;
    grid-template-columns: 14rem minmax(0, 1fr);
    gap: 1rem;
    height: min(30rem, 56vh);
  }
  .list {
    margin: 0 0 0 -0.6rem;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .item {
    display: grid;
    gap: 1px;
    width: 100%;
    padding: 0.5rem 0.6rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .item:hover {
    background: var(--hover);
  }
  .item[aria-pressed='true'] {
    background: var(--accent-soft);
  }
  .item strong {
    font-weight: 600;
  }
  .item span,
  .item small {
    overflow: hidden;
    color: var(--text-soft);
    font-size: var(--t-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .item small {
    color: var(--text-faint);
    font-size: var(--t-xs);
  }
  .preview {
    overflow-y: auto;
    padding: 1rem 1.2rem;
    border-radius: var(--radius);
    background: var(--panel);
  }
  .message {
    margin-top: 0.8rem;
  }
  .foot {
    flex: 1;
  }
</style>
