<script lang="ts">
  /**
   * Volet secondaire du split-screen : une note affichée en lecture seule,
   * à côté de l'éditeur. Le contenu suit le store — une note modifiée dans
   * l'éditeur principal (ou une autre fenêtre de l'app) reste à jour ici.
   * Un clic sur un lien [[…]] ouvre la cible dans l'éditeur principal.
   */
  import Icon from './Icon.svelte';
  import MarkdownPreview from '../editor/MarkdownPreview.svelte';
  import EmptyState from './EmptyState.svelte';
  import { notes, selectNote, splitNote, splitNoteId } from '../stores/workspace';
  import { formatRelative } from '../utils/format';

  const note = $derived($splitNote);

  function close(): void {
    splitNoteId.set(null);
  }
</script>

<aside class="split-pane" aria-label="Volet secondaire">
  <header>
      <select
        class="input"
        value={note?.id ?? ''}
        aria-label="Note affichée dans le volet secondaire"
        onchange={(e) => splitNoteId.set((e.target as HTMLSelectElement).value || null)}
      >
        <option value="">Choisir une note…</option>
        {#each $notes as n (n.id)}
          <option value={n.id}>{n.title || 'Sans titre'}</option>
        {/each}
      </select>
    {#if note}
      <span class="meta">Modifiée {formatRelative(note.updatedAt)}</span>
    {/if}
    <button class="icon-btn" title="Fermer le volet (Échap)" aria-label="Fermer le volet secondaire" onclick={close}>
      <Icon name="x" size={16} />
    </button>
  </header>

  {#if note}
    <div class="body">
      <MarkdownPreview content={note.content} onWikiLink={(id) => void selectNote(id)} />
    </div>
  {:else}
    <EmptyState
      icon="notes"
      title="Une note à côté"
      message="Choisissez une note : elle reste affichée ici en lecture pendant que vous écrivez dans l'autre volet."
    />
  {/if}
</aside>

<style>
  .split-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-left: 1px solid var(--border);
    background: var(--app-bg);
  }
  header {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    height: 48px;
    flex-shrink: 0;
    padding: 0 0.7rem 0 1rem;
    border-bottom: 1px solid var(--border);
  }
  select {
    width: auto;
    min-width: 0;
    max-width: 18rem;
    height: 30px;
    padding: 0 0.5rem;
  }
  .meta {
    overflow: hidden;
    color: var(--text-faint);
    font-size: var(--t-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .icon-btn {
    margin-left: auto;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 1.6rem 1.8rem;
  }
</style>
