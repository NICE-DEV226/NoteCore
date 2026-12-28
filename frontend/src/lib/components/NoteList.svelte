<script lang="ts">
  /**
   * Zone B — Liste des notes (cahier des charges §4.2)
   * Recherche (titre, contenu, étiquettes — §3.3), filtres, état vide,
   * extraits et dates de modification (§4.2). Dans une matière, l'en-tête est
   * la couverture du cahier.
   */
  import Icon from './Icon.svelte';
  import EmptyState from './EmptyState.svelte';
  import { tick } from 'svelte';
  import { derived, get } from 'svelte/store';
  import { dragging, folderPicker, listCollapsed } from '../stores/ui';
  import { folderPath, pathLabel } from '../utils/folders';
  import type { Note } from '../api/types';
  import { excerpt, formatRelative, snippetParts } from '../utils/format';
  import { SEARCH_INPUT_ID } from '../constants';
  import {
    acceptAllConfident,
    acceptSuggestion,
    clearSelection,
    inboxSuggestions,
    moveNotesTo,
    selectedIds,
    covers,
    createNote,
    currentView,
    openView,
    favoritesCount,
    filteredNotes,
    folders,
    hasAnyNote,
    inboxCount,
    remoteSearchHits,
    searchPending,
    searchQuery,
    selectNote,
    selectedNoteId,
    togglePin
  } from '../stores/workspace';

  /** Filtres de la zone Notes : autrefois des entrées de sidebar. */
  const NOTE_FILTERS = [
    { kind: 'all', label: 'Toutes' },
    { kind: 'recent', label: 'Récentes' },
    { kind: 'favorites', label: 'Favoris' },
    { kind: 'inbox', label: 'À classer' }
  ] as const;

  function setFilter(kind: (typeof NOTE_FILTERS)[number]['kind']): void {
    openView({ kind });
  }

  /** Titre lisible de la vue active (en-tête de section de la liste). */
  const viewTitle = derived([currentView, folders], ([$view, $folders]) => {
    switch ($view.kind) {
      case 'all':
        return 'Toutes les notes';
      case 'favorites':
        return 'Favoris';
      case 'recent':
        return 'Récentes';
      case 'folder':
        return $folders.find((f) => f.id === $view.folderId)?.name ?? 'Dossier';
      case 'inbox':
        return 'À classer';
      case 'tag':
        return `#${$view.tag}`;
      default:
        return 'Notes';
    }
  });

  /**
   * État vide propre à la vue active (cahier des charges §4.3) : un
   * dossier vide, une liste de favoris sans étoile et une recherche sans
   * résultat ne sont pas la même situation et ne se disent pas pareil.
   */
  const emptyView = derived([currentView, folders], ([$view, $folders]) => {
    switch ($view.kind) {
      case 'favorites':
        return {
          icon: 'notes' as const,
          title: 'Aucun favori',
          message: 'Ajoutez une étoile à une note pour la retrouver ici.'
        };
      case 'recent':
        return {
          icon: 'notes' as const,
          title: 'Aucune note récente',
          message: 'Vos notes les plus récemment modifiées apparaîtront ici.'
        };
      case 'folder': {
        const name = $folders.find((f) => f.id === $view.folderId)?.name ?? 'Ce dossier';
        return {
          icon: 'notes' as const,
          title: `« ${name} » est vide`,
          message: 'Créez une note dans ce dossier pour le remplir.'
        };
      }
      case 'inbox':
        return {
          icon: 'notes' as const,
          title: 'Tout est rangé',
          message: 'Les notes sans dossier apparaîtront ici, avec des propositions de rangement.'
        };
      case 'tag':
        return {
          icon: 'notes' as const,
          title: `Aucune note #${$view.tag}`,
          message: 'Les notes portant cette étiquette apparaîtront ici.'
        };
      default:
        return {
          icon: 'notes' as const,
          title: 'Aucune note',
          message: 'Créez une note pour commencer.'
        };
    }
  });

  // --- sélection multiple et glisser-déposer -----------------------------------
  let anchorId: string | null = null;

  /** Ordre d'affichage de toutes les notes de la liste (pour la sélection par plage). */
  const orderedIds = $derived($filteredNotes.map((n) => n.id));

  function onItemClick(e: MouseEvent, id: string): void {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      selectedIds.update((set) => {
        const next = new Set(set);
        if (!next.delete(id)) next.add(id);
        return next;
      });
      anchorId = id;
      return;
    }
    if (e.shiftKey && anchorId) {
      e.preventDefault();
      const a = orderedIds.indexOf(anchorId);
      const b = orderedIds.indexOf(id);
      if (a >= 0 && b >= 0) {
        const [from, to] = a < b ? [a, b] : [b, a];
        selectedIds.set(new Set(orderedIds.slice(from, to + 1)));
      }
      return;
    }
    anchorId = id;
    clearSelection();
    void selectNote(id);
  }

  function onItemDragStart(e: DragEvent, id: string): void {
    // Glisser une note cochée emporte toute la sélection ; sinon, la note seule.
    const ids = get(selectedIds).has(id) ? [...get(selectedIds)] : [id];
    e.dataTransfer?.setData('application/x-notecore-notes', JSON.stringify(ids));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    dragging.set({ kind: 'notes', ids });
  }

  function moveSelectionTo(): void {
    const ids = [...$selectedIds];
    folderPicker.set({
      title: `Ranger ${ids.length} note${ids.length > 1 ? 's' : ''} dans…`,
      exclude: [],
      current: null,
      rootLabel: 'Sans dossier (racine)',
      onpick: (target) => void moveNotesTo(ids, target)
    });
  }

  // --- boîte « À classer » : propositions de dossier ---------------------------
  const confidentCount = $derived(
    [...$inboxSuggestions.values()].filter((l) => l[0]?.confidence === 'high').length
  );
  let tidying = $state(false);
  let tidyMessage = $state('');

  async function tidyAll(): Promise<void> {
    tidying = true;
    tidyMessage = '';
    const n = await acceptAllConfident();
    tidyMessage = n > 0 ? `${n} note${n > 1 ? 's' : ''} rangée${n > 1 ? 's' : ''}. Les autres attendent votre décision.` : '';
    tidying = false;
    setTimeout(() => (tidyMessage = ''), 6000);
  }

  const confidenceLabel = { high: 'Très probable', medium: 'Probable', low: 'Possible' } as const;

  /** Création depuis un état vide : la note rejoint la vue active. */
  function createNoteHere(): void {
    const view = $currentView;
    void createNote(view.kind === 'folder' ? view.folderId : null);
  }

  /** Regroupe les notes (déjà triées : épinglées, puis récentes) par période. */
  interface Group {
    label: string;
    notes: Note[];
  }

  function periodLabel(iso: string, now: Date): string {
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((day(now) - day(new Date(iso))) / 86_400_000);
    if (diffDays <= 0) return "Aujourd'hui";
    if (diffDays === 1) return 'Hier';
    if (diffDays < 7) return 'Cette semaine';
    if (diffDays < 31) return 'Ce mois-ci';
    return 'Plus ancien';
  }

  function groupNotes(list: Note[], searching: boolean): Group[] {
    if (searching) return [{ label: '', notes: list }];
    const groups: Group[] = [];
    const now = new Date();
    for (const note of list) {
      const label = note.isPinned ? 'Épinglées' : periodLabel(note.updatedAt, now);
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.notes.push(note);
      else groups.push({ label, notes: [note] });
    }
    return groups;
  }

  /** Dossier ouvert : sa couverture remplace l'en-tête, ses parents le situent. */
  const folderId = $derived($currentView.kind === 'folder' ? $currentView.folderId : null);
  const parents = $derived(folderId ? pathLabel(folderPath($folders, folderId).slice(0, -1)) : '');
  const folderNames = $derived(new Map($folders.map((f) => [f.id, f.name])));

  let searchShown = $state(false);
  const searching = $derived(searchShown || $searchQuery !== '');

  async function toggleSearch(): Promise<void> {
    if (searching) {
      searchShown = false;
      searchQuery.set('');
      return;
    }
    searchShown = true;
    await tick();
    document.getElementById(SEARCH_INPUT_ID)?.focus();
  }

  const groups = $derived(
    groupNotes($filteredNotes, $searchQuery.trim().length > 0 || $currentView.kind === 'recent')
  );
</script>

<section class="note-list" aria-label="Liste des notes">
  <header class:cover={folderId} data-cover={folderId ? $covers.get(folderId) : undefined}>
    {#if parents}<p class="parents">{parents}</p>{/if}
    <div class="head-row">
      <h2>{$viewTitle}</h2>
      <button class="icon-btn" aria-pressed={searching} title="Filtrer cette liste" aria-label="Filtrer cette liste" onclick={() => void toggleSearch()}>
        <Icon name="search" />
      </button>
      {#if folderId}
        <button class="icon-btn" title="Nouvelle note dans ce dossier" aria-label="Nouvelle note dans ce dossier" onclick={createNoteHere}>
          <Icon name="plus" size={17} stroke={2} />
        </button>
      {/if}
      <button class="icon-btn" title="Masquer la liste" aria-label="Masquer la liste des notes" onclick={() => listCollapsed.set(true)}>
        <Icon name="chevron-left" />
      </button>
    </div>
    <p class="list-count">{$filteredNotes.length} note{$filteredNotes.length > 1 ? 's' : ''}</p>
  </header>

  {#if searching}
    <div class="search">
      <Icon name="search" size={14} />
      <input
        id={SEARCH_INPUT_ID}
        type="search"
        placeholder="Titre, contenu ou étiquette"
        bind:value={$searchQuery}
        aria-label="Rechercher dans cette liste"
        onkeydown={(e) => e.key === 'Escape' && void toggleSearch()}
      />
      <button class="icon-btn sm" title="Fermer la recherche" aria-label="Fermer la recherche" onclick={() => void toggleSearch()}>
        <Icon name="x" size={13} />
      </button>
    </div>
  {/if}

  {#if !folderId && $currentView.kind !== 'tag'}
    <div class="filters" role="group" aria-label="Filtrer les notes">
      {#each NOTE_FILTERS as f (f.kind)}
        <button aria-pressed={$currentView.kind === f.kind} onclick={() => setFilter(f.kind)}>
          {f.label}
          {#if f.kind === 'favorites' && $favoritesCount > 0}<span>{$favoritesCount}</span>{/if}
          {#if f.kind === 'inbox' && $inboxCount > 0}<span>{$inboxCount}</span>{/if}
        </button>
      {/each}
    </div>
  {/if}

  {#if $selectedIds.size > 0}
    <div class="selbar" role="status">
      <strong>{$selectedIds.size}</strong> sélectionnée{$selectedIds.size > 1 ? 's' : ''}
      <span class="grow"></span>
      <button class="btn sm primary" onclick={moveSelectionTo}>Ranger dans…</button>
      <button class="btn sm ghost" onclick={clearSelection}>Annuler</button>
    </div>
  {:else if $currentView.kind === 'inbox' && $filteredNotes.length > 0}
    <div class="tidy">
      <p>
        {#if confidentCount > 0}
          <strong>{confidentCount}</strong> note{confidentCount > 1 ? 's' : ''} {confidentCount > 1 ? 'ont' : 'a'} un dossier évident.
        {:else}
          Aucune proposition évidente : choisissez note par note.
        {/if}
      </p>
      {#if confidentCount > 0}
        <button class="btn sm primary" disabled={tidying} onclick={() => void tidyAll()}>Ranger les {confidentCount} sûre{confidentCount > 1 ? 's' : ''}</button>
      {/if}
      {#if tidyMessage}<small>{tidyMessage}</small>{/if}
    </div>
  {/if}

  <div class="list-inner">
    {#if $hasAnyNote && $searchPending}
      <EmptyState
        icon="search"
        title="Recherche…"
        message="Le moteur de recherche parcourt le titre, le contenu et les étiquettes de vos notes."
      />
    {:else if !$hasAnyNote}
      <EmptyState
        icon="notes"
        title="Aucune note créée"
        message="Créez votre première note pour commencer à organiser vos cours et vos projets."
        actionLabel="Créer une note"
        onaction={createNoteHere}
      />
    {:else if $filteredNotes.length === 0}
      {#if $searchQuery.trim()}
        <EmptyState
          icon="search"
          title="Aucun résultat"
          message={`Aucune note ne correspond à « ${$searchQuery.trim()} ». Vérifiez l'orthographe ou essayez d'autres mots.`}
          actionLabel="Effacer la recherche"
          onaction={() => searchQuery.set('')}
        />
      {:else}
        <EmptyState
          icon={$emptyView.icon}
          title={$emptyView.title}
          message={$emptyView.message}
          actionLabel="Créer une note"
          onaction={createNoteHere}
        />
      {/if}
    {:else}
      {#each groups as group (group.label)}
        <section class="group">
          {#if group.label}
            <h3 class="group-label">{group.label}</h3>
          {/if}
          <ul>
            {#each group.notes as note (note.id)}
              {@const hit = $remoteSearchHits?.get(note.id) ?? null}
              <li
                class="item-row"
                class:active={$selectedNoteId === note.id}
                class:picked={$selectedIds.has(note.id)}
                draggable="true"
                ondragstart={(e) => onItemDragStart(e, note.id)}
                ondragend={() => dragging.set(null)}
              >
                <button
                  class="item"
                  aria-current={$selectedNoteId === note.id ? 'true' : undefined}
                  aria-pressed={$selectedIds.has(note.id) ? 'true' : undefined}
                  onclick={(e) => onItemClick(e, note.id)}
                >
                  <span class="title">{note.title || 'Sans titre'}</span>
                  {#if hit}
                    <span class="excerpt">
                      {#if hit.kind === 'attachment'}<span class="pj-badge">PJ</span>{/if}
                      {#each snippetParts(hit.excerpt) as part}{#if part.hit}<mark>{part.text}</mark
                          >{:else}{part.text}{/if}{/each}
                    </span>
                  {:else}
                    <span class="excerpt">{excerpt(note.content, 140) || 'Note vide'}</span>
                  {/if}
                  <span class="meta">
                    {#if note.folderId !== folderId}
                      <span class="where">
                        <span class="square" data-cover={note.folderId ? $covers.get(note.folderId) : undefined}></span>
                        <span class="where-name">{(note.folderId && folderNames.get(note.folderId)) || 'À classer'}</span>
                      </span>
                    {/if}
                    <span class="when">{formatRelative(note.updatedAt)}</span>
                    {#each (note.tags ?? []).slice(0, 2) as tag (tag)}<span class="tag-text">{tag}</span>{/each}
                  </span>
                </button>
                <button
                  class="icon-btn sm pin"
                  class:pinned={note.isPinned}
                  aria-pressed={note.isPinned}
                  title={note.isPinned ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                  onclick={() => void togglePin(note.id)}
                >
                  <Icon name="star" size={14} filled={note.isPinned} />
                </button>
                {#if $currentView.kind === 'inbox'}
                  {@const top = $inboxSuggestions.get(note.id)?.[0]}
                  <div class="suggest" class:none={!top}>
                    {#if top}
                      <span class="why" title={[top.tags.length ? `Étiquettes en commun : ${top.tags.join(', ')}` : '', top.terms.length ? `Mots en commun : ${top.terms.join(', ')}` : ''].filter(Boolean).join(' — ') || 'Vocabulaire proche des notes de ce dossier'}>
                        <span class="square" data-cover={$covers.get(top.folderId)}></span>
                        <span class="path">{pathLabel(top.path)}</span>
                        <em class={top.confidence}>{confidenceLabel[top.confidence]}</em>
                      </span>
                      <button class="btn sm" onclick={() => void acceptSuggestion(note.id, top.folderId)}>Ranger</button>
                    {:else}
                      <span class="why muted">Pas de proposition : trop peu de texte ou aucun dossier proche.</span>
                    {/if}
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    {/if}
  </div>
</section>

<style>
  .note-list {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-right: 1px solid var(--border);
    background: var(--panel);
  }

  header {
    padding: 0.75rem 0.6rem 0.6rem 1rem;
  }
  /* La couverture du cahier : la matière se reconnaît avant de lire son nom. */
  header.cover {
    view-transition-name: notebook;
    --text-soft: var(--on-cover);
    --text-faint: var(--on-cover);
    --hover: color-mix(in oklab, var(--on-cover) 16%, transparent);
    --accent-soft: color-mix(in oklab, var(--on-cover) 22%, transparent);
    --accent-text: var(--on-cover);
    padding-top: 1rem;
    padding-bottom: 0.9rem;
    background: var(--cover);
    color: var(--on-cover);
  }
  header.cover .icon-btn:hover {
    color: var(--on-cover);
  }
  .head-row {
    display: flex;
    align-items: center;
    gap: 1px;
  }
  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-heading);
    font-size: var(--t-lg);
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .cover h2 {
    font-size: var(--t-xl);
    line-height: 1.25;
  }
  .parents,
  .list-count {
    margin: 0;
    color: var(--text-faint);
    font-size: var(--t-sm);
    font-variant-numeric: tabular-nums;
  }

  .filters {
    display: flex;
    gap: 0.1rem;
    padding: 0 0.5rem;
    border-bottom: 1px solid var(--border);
  }
  .filters button {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    height: 32px;
    margin-bottom: -1px;
    padding: 0 0.5rem;
    border: none;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: var(--t-sm);
    white-space: nowrap;
    cursor: pointer;
  }
  .filters button:hover {
    color: var(--text);
  }
  .filters button[aria-pressed='true'] {
    border-bottom-color: var(--accent);
    color: var(--text);
    font-weight: 600;
  }
  .filters span {
    color: var(--text-faint);
    font-size: var(--t-xs);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    height: 34px;
    margin: 0.6rem 0.6rem 0.4rem;
    padding: 0 0.3rem 0 0.6rem;
    border: 1px solid var(--accent);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text-faint);
  }
  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--text);
    font: inherit;
  }
  .search input::placeholder {
    color: var(--text-faint);
  }
  .search input::-webkit-search-cancel-button {
    display: none;
  }

  .list-inner {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0.25rem 0.5rem 1rem;
  }
  .group-label {
    margin: 1rem 0.5rem 0.3rem;
    color: var(--text-faint);
    font-size: var(--t-xs);
    font-weight: 600;
  }
  ul {
    display: grid;
    gap: 1px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .item-row {
    position: relative;
    border-radius: var(--radius);
  }
  .item-row:hover {
    background: var(--hover);
  }
  .item-row.active {
    background: var(--surface);
    box-shadow: 0 0 0 1px var(--border), var(--shadow-sm);
  }
  .item-row.picked {
    background: var(--accent-soft);
    box-shadow: 0 0 0 1px var(--accent);
  }
  .item {
    display: grid;
    gap: 0.15rem;
    width: 100%;
    padding: var(--item-pad) 0.6rem;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .title {
    padding-right: 1.4rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 650;
  }
  .excerpt {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    color: var(--text-soft);
    font-size: var(--t-sm);
    line-height: 1.4;
  }
  .excerpt :global(mark) {
    border-radius: 2px;
    background: var(--mark-bg);
    color: inherit;
  }
  .pj-badge {
    margin-right: 0.3rem;
    padding: 0 0.3rem;
    border-radius: 3px;
    background: var(--chip-bg);
    font-size: var(--t-xs);
    font-weight: 600;
  }
  .meta {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
    margin-top: 0.15rem;
    overflow: hidden;
    color: var(--text-faint);
    font-size: var(--t-xs);
  }
  .where {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
    color: var(--text-soft);
  }
  .where-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .when {
    flex-shrink: 0;
  }
  .pin {
    position: absolute;
    top: 0.4rem;
    right: 0.3rem;
    opacity: 0;
  }
  .item-row:hover .pin,
  .pin:focus-visible,
  .pin.pinned {
    opacity: 1;
  }
  .pin.pinned {
    background: transparent;
    color: var(--warning);
  }

  .selbar {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    margin: 0.5rem 0.6rem 0;
    padding: 0.3rem 0.3rem 0.3rem 0.7rem;
    border-radius: var(--radius);
    background: var(--accent-soft);
    font-size: var(--t-sm);
  }
  .selbar .grow {
    flex: 1;
  }
  .tidy {
    display: grid;
    justify-items: start;
    gap: 0.5rem;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
    font-size: var(--t-sm);
  }
  .tidy p {
    margin: 0;
  }
  .tidy small {
    color: var(--text-soft);
  }
  .suggest {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0 0.5rem 0.6rem 0.6rem;
    font-size: var(--t-sm);
  }
  .why {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }
  .why.muted {
    color: var(--text-faint);
    font-size: var(--t-xs);
  }
  .why .path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .why em {
    flex-shrink: 0;
    color: var(--text-faint);
    font-size: var(--t-xs);
    font-style: normal;
  }
  .why em.high {
    color: var(--success);
  }
</style>
