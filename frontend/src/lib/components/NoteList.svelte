<script lang="ts">
  /**
   * Zone B — Liste des notes (cahier des charges §4.2)
   * Recherche (titre, contenu, étiquettes — §3.3), filtres, état vide,
   * extraits et dates de modification (§4.2). Chaque note a la même hauteur :
   * l'œil suit une colonne de titres, et seules les lignes visibles existent.
   */
  import Icon from './Icon.svelte';
  import EmptyState from './EmptyState.svelte';
  import { tick, untrack } from 'svelte';
  import { derived, get } from 'svelte/store';
  import { dragging, folderPicker, listCollapsed } from '../stores/ui';
  import { folderPath, pathLabel } from '../utils/folders';
  import type { Note } from '../api/types';
  import { excerpt, formatFullDate, formatShort, snippetParts } from '../utils/format';
  import { offsets, reveal, visible } from '../utils/rows';
  import { display } from '../stores/display';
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
  import { locale, tr, trn } from '../i18n.ts';

  /** Filtres de la zone Notes : autrefois des entrées de sidebar. */
  const NOTE_FILTERS = [
    { kind: 'all', label: tr('All') },
    { kind: 'favorites', label: tr('Favorites') },
    { kind: 'inbox', label: tr('Unsorted') }
  ] as const;

  function setFilter(kind: (typeof NOTE_FILTERS)[number]['kind']): void {
    currentView.set({ kind }); // les onglets d'une même liste gardent le texte cherché
  }

  /** Titre lisible de la vue active (en-tête de section de la liste). */
  const viewTitle = derived([currentView, folders], ([$view, $folders]) => {
    switch ($view.kind) {
      case 'all':
        return tr('All notes');
      case 'favorites':
        return tr('Favorites');
      case 'folder':
        return $folders.find((f) => f.id === $view.folderId)?.name ?? tr('Folder');
      case 'inbox':
        return tr('Unsorted');
      case 'tag':
        return `#${$view.tag}`;
      default:
        return tr('Notes');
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
          title: tr('No favorites'),
          message: tr('Star a note to find it here.')
        };
      case 'folder': {
        const name = $folders.find((f) => f.id === $view.folderId)?.name ?? tr('This folder');
        return {
          icon: 'notes' as const,
          title: tr('“{name}” is empty', { name }),
          message: tr('Create a note in this folder to fill it.')
        };
      }
      case 'inbox':
        return {
          icon: 'notes' as const,
          title: tr('Everything is sorted'),
          message: tr('Notes without a folder will appear here, with suggestions.')
        };
      case 'tag':
        return {
          icon: 'notes' as const,
          title: tr('No note tagged #{tag}', { tag: $view.tag }),
          message: tr('Notes with this tag will appear here.')
        };
      default:
        return {
          icon: 'notes' as const,
          title: tr('No notes'),
          message: tr('Create a note to get started.')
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
      title: trn(ids.length, 'Move {n} note to…', 'Move {n} notes to…'),
      exclude: [],
      current: null,
      rootLabel: tr('No folder (top level)'),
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
    tidyMessage = n > 0 ? trn(n, '{n} note moved. The others are waiting for your decision.', '{n} notes moved. The others are waiting for your decision.') : '';
    tidying = false;
    setTimeout(() => (tidyMessage = ''), 6000);
  }

  const confidenceLabel = { high: tr('Very likely'), medium: tr('Likely'), low: tr('Possible') } as const;

  /** Création depuis un état vide : la note rejoint la vue active. */
  function createNoteHere(): void {
    const view = $currentView;
    void createNote(view.kind === 'folder' ? view.folderId : null);
  }

  // --- lignes : intertitres et notes ---------------------------------------
  type Row = { key: string; height: number } & ({ label: string } | { note: Note; rank: number });

  const months = new Map<number, string>();
  function periodLabel(iso: string, now: Date): string {
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const date = new Date(iso);
    const diffDays = Math.round((day(now) - day(date)) / 86_400_000);
    if (diffDays <= 0) return tr('Today');
    if (diffDays === 1) return tr('Yesterday');
    if (diffDays < 7) return tr('Last 7 days');
    if (diffDays < 31) return tr('Last 30 days');
    // Écrire une date coûte cher : une fois par mois, pas une fois par note.
    const key = date.getFullYear() * 12 + date.getMonth();
    let month = months.get(key);
    if (!month) {
      month = date.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
      months.set(key, (month = month[0].toUpperCase() + month.slice(1)));
    }
    return month;
  }

  const searchingText = $derived($searchQuery.trim().length > 0);
  const rowHeight = $derived(($display.density === 'compact' ? 46 : 56) + (searchingText ? 18 : 0) + ($currentView.kind === 'inbox' ? 38 : 0));

  const rows = $derived.by(() => {
    const out: Row[] = [];
    const now = new Date();
    let last = '';
    for (const [rank, note] of $filteredNotes.entries()) {
      const label = searchingText ? '' : note.isPinned ? tr('Favorites') : periodLabel(note.updatedAt, now);
      // Dans « Favoris », l'intertitre redirait le titre.
      if (label !== last && !(note.isPinned && $currentView.kind === 'favorites')) out.push({ key: label, height: out.length ? 40 : 30, label });
      last = label;
      out.push({ key: note.id, height: rowHeight, note, rank });
    }
    return out;
  });
  const tops = $derived(offsets(rows.map((r) => r.height)));

  let scroller = $state<HTMLElement>();
  let scrollTop = $state(0);
  let paneHeight = $state(0);
  const range = $derived(visible(tops, scrollTop, paneHeight));

  function show(i: number): void {
    if (scroller) scroller.scrollTop = reveal(tops, i, scroller.scrollTop, paneHeight);
  }

  // La note qu'on vient d'ouvrir ailleurs (recherche, accueil) se voit aussi ici.
  $effect(() => {
    const id = $selectedNoteId;
    if (!id || !paneHeight) return;
    untrack(() => {
      const i = rows.findIndex((r) => r.key === id);
      if (i >= 0) show(i);
    });
  });

  /** Flèches : d'une note à l'autre, sans quitter le clavier. */
  async function onListKey(e: KeyboardEvent): Promise<void> {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const from = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
    if (!step || !from) return;
    e.preventDefault();
    let i = Number(from.dataset.row) + step;
    while (rows[i] && 'label' in rows[i]) i += step;
    if (!rows[i]) return;
    show(i);
    await tick();
    scroller?.querySelector<HTMLElement>(`[data-row="${i}"] .item`)?.focus();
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
</script>

<section class="note-list" aria-label={tr('List of notes')}>
  <header>
    {#if parents}<p class="parents">{parents}</p>{/if}
    <!-- À la place du titre : la liste ne bouge pas sous le pointeur entre deux clics. -->
    {#if $selectedIds.size > 0}
      <div class="head-row selbar">
        <strong role="status">{trn($selectedIds.size, '{n} selected', '{n} notes selected')}</strong>
        <button class="btn sm primary" onclick={moveSelectionTo}>{tr('Move to…')}</button>
        <button class="icon-btn" title={tr('Cancel')} aria-label={tr('Cancel')} onclick={clearSelection}><Icon name="x" /></button>
      </div>
    {:else}
      <div class="head-row">
        <h2>{#if folderId}<i class="square" data-cover={$covers.get(folderId)}></i>{/if}<span>{$viewTitle}</span> <small>{$filteredNotes.length}</small></h2>
        <button class="icon-btn" aria-pressed={searching} title={tr('Filter this list')} aria-label={tr('Filter this list')} onclick={() => void toggleSearch()}>
          <Icon name="search" />
        </button>
        {#if folderId}
          <button class="icon-btn" title={tr('New note in this folder')} aria-label={tr('New note in this folder')} onclick={createNoteHere}>
            <Icon name="plus" size={17} stroke={2} />
          </button>
        {/if}
        <button class="icon-btn" title={tr('Hide the list')} aria-label={tr('Hide the note list')} onclick={() => listCollapsed.set(true)}>
          <Icon name="chevron-left" />
        </button>
      </div>
    {/if}
  </header>

  {#if searching}
    <div class="search">
      <Icon name="search" size={14} />
      <input
        id={SEARCH_INPUT_ID}
        type="search"
        placeholder={tr('Title, content or tag')}
        bind:value={$searchQuery}
        aria-label={tr('Search this list')}
        onkeydown={(e) => e.key === 'Escape' && void toggleSearch()}
      />
      <button class="icon-btn sm" title={tr('Close the search')} aria-label={tr('Close the search')} onclick={() => void toggleSearch()}>
        <Icon name="x" size={13} />
      </button>
    </div>
  {/if}

  {#if !folderId && $currentView.kind !== 'tag'}
    <div class="filters" role="group" aria-label={tr('Filter notes')}>
      {#each NOTE_FILTERS as f (f.kind)}
        <button aria-pressed={$currentView.kind === f.kind} onclick={() => setFilter(f.kind)}>
          {f.label}
          {#if f.kind === 'favorites' && $favoritesCount > 0}<span>{$favoritesCount}</span>{/if}
          {#if f.kind === 'inbox' && $inboxCount > 0}<span>{$inboxCount}</span>{/if}
        </button>
      {/each}
    </div>
  {/if}

  {#if $currentView.kind === 'inbox' && $filteredNotes.length > 0}
    <div class="tidy">
      <p>
        {#if confidentCount > 0}
          {trn(confidentCount, '{n} note has an obvious folder.', '{n} notes have an obvious folder.')}
        {:else}
          {tr('No obvious suggestion: decide note by note.')}
        {/if}
      </p>
      {#if confidentCount > 0}
        <button class="btn sm primary" disabled={tidying} onclick={() => void tidyAll()}>{trn(confidentCount, 'Move the sure one', 'Move the {n} sure ones')}</button>
      {/if}
      {#if tidyMessage}<small>{tidyMessage}</small>{/if}
    </div>
  {/if}

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="list-inner" bind:this={scroller} bind:clientHeight={paneHeight} onscroll={() => (scrollTop = scroller?.scrollTop ?? 0)} onkeydown={(e) => void onListKey(e)}>
    {#if $hasAnyNote && $searchPending}
      <EmptyState
        icon="search"
        title={tr('Searching…')}
        message={tr('The search goes through the title, content and tags of your notes.')}
      />
    {:else if !$hasAnyNote}
      <EmptyState
        icon="notes"
        title={tr('No notes yet')}
        message={tr('Create your first note to get started. File it whenever you like.')}
        actionLabel={tr('Create a note')}
        onaction={createNoteHere}
      />
    {:else if $filteredNotes.length === 0}
      {#if $searchQuery.trim()}
        <EmptyState
          icon="search"
          title={tr('No results')}
          message={tr('No note matches “{query}”. Check the spelling or try other words.', { query: $searchQuery.trim() })}
          actionLabel={tr('Clear the search')}
          onaction={() => searchQuery.set('')}
        />
      {:else}
        <EmptyState
          icon={$emptyView.icon}
          title={$emptyView.title}
          message={$emptyView.message}
          actionLabel={tr('Create a note')}
          onaction={createNoteHere}
        />
      {/if}
    {:else}
      <ul style:height="{tops[rows.length]}px">
        {#each rows.slice(...range) as row, k (row.key)}
          {@const i = range[0] + k}
          {#if 'label' in row}
            <li class="group-label" style:top="{tops[i]}px" style:height="{row.height}px"><h3>{row.label}</h3></li>
          {:else}
            {@const note = row.note}
            {@const hit = $remoteSearchHits?.get(note.id) ?? null}
            {@const top = $currentView.kind === 'inbox' ? $inboxSuggestions.get(note.id)?.[0] : undefined}
            <li
              class="item-row"
              class:active={$selectedNoteId === note.id}
              class:picked={$selectedIds.has(note.id)}
              style:top="{tops[i]}px"
              style:height="{row.height}px"
              data-row={i}
              aria-posinset={row.rank + 1}
              aria-setsize={$filteredNotes.length}
              draggable="true"
              ondragstart={(e) => onItemDragStart(e, note.id)}
              ondragend={() => dragging.set(null)}
            >
              <button
                class="item"
                class:plain={folderId !== null}
                aria-current={$selectedNoteId === note.id ? 'true' : undefined}
                aria-pressed={$selectedIds.has(note.id) ? 'true' : undefined}
                onclick={(e) => onItemClick(e, note.id)}
              >
                {#if folderId === null}<span class="square" data-cover={note.folderId ? $covers.get(note.folderId) : undefined}></span>{/if}
                <span class="title">{note.title || tr('Untitled')}</span>
                <time datetime={note.updatedAt} title={tr('Edited on {date}', { date: formatFullDate(note.updatedAt) })}>{formatShort(note.updatedAt)}</time>
                <span class="excerpt" class:long={searchingText}>
                  {#if note.folderId !== folderId}<span class="where">{(note.folderId && folderNames.get(note.folderId)) || tr('Unsorted')}</span>{/if}
                  {#if hit?.excerpt}
                    {#if hit.kind === 'attachment'}<span class="pj-badge">{tr('Attachment')}</span>{/if}
                    {#each snippetParts(hit.excerpt) as part}{#if part.hit}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}
                  {:else}{excerpt(note.content) || tr('Empty note')}{/if}
                </span>
              </button>
              <button
                class="icon-btn sm pin"
                class:pinned={note.isPinned}
                aria-pressed={note.isPinned}
                title={note.isPinned ? tr('Remove from favorites') : tr('Add to favorites')}
                onclick={() => void togglePin(note.id)}
              >
                <Icon name="star" size={14} filled={note.isPinned} />
              </button>
              {#if $currentView.kind === 'inbox'}
                <div class="suggest">
                  {#if top}
                    <span class="why" title={[top.tags.length ? tr('Tags in common: {tags}', { tags: top.tags.join(', ') }) : '', top.terms.length ? tr('Words in common: {words}', { words: top.terms.join(', ') }) : ''].filter(Boolean).join(' — ') || tr('Vocabulary close to the notes of this folder')}>
                      <span class="square" data-cover={$covers.get(top.folderId)}></span>
                      <span class="path">{pathLabel(top.path)}</span>
                      <em class={top.confidence}>{confidenceLabel[top.confidence]}</em>
                    </span>
                    <button class="btn sm" onclick={() => void acceptSuggestion(note.id, top.folderId)}>{tr('Move')}</button>
                  {:else}
                    <span class="why muted">{tr('No close folder')}</span>
                  {/if}
                </div>
              {/if}
            </li>
          {/if}
        {/each}
      </ul>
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
  .head-row {
    display: flex;
    align-items: center;
    gap: 1px;
  }
  h2 {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
    margin: 0;
    white-space: nowrap;
    font-family: var(--font-heading);
    font-size: var(--t-lg);
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  h2 span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  h2 small {
    color: var(--text-faint);
    font-family: var(--font-ui);
    font-size: var(--t-sm);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0;
  }
  .parents {
    margin: 0;
    color: var(--text-faint);
    font-size: var(--t-sm);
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
  ul {
    position: relative;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    position: absolute;
    inset-inline: 0;
  }
  .group-label {
    display: flex;
    align-items: flex-end;
    padding: 0 0.6rem 0.4rem;
  }
  h3 {
    margin: 0;
    color: var(--text-faint);
    font-size: var(--t-xs);
    font-weight: 600;
  }

  .item-row {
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
  /* Repère, titre, date : trois colonnes que l'œil descend sans les chercher. */
  .item {
    display: grid;
    grid-template-columns: 10px minmax(0, 1fr) auto;
    align-items: baseline;
    column-gap: 0.65rem;
    width: 100%;
    padding: var(--item-pad) 0.7rem 0 0.6rem;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: inherit;
    font: inherit;
    line-height: 1.35;
    text-align: left;
    cursor: pointer;
  }
  .item.plain {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .item-row:not(:has(.suggest)) .item {
    height: 100%;
    align-content: start;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  time {
    color: var(--text-faint);
    font-size: var(--t-xs);
    font-variant-numeric: tabular-nums;
  }
  .excerpt {
    grid-column: 2 / -1;
    overflow: hidden;
    color: var(--text-faint);
    font-size: var(--t-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .plain .excerpt {
    grid-column: 1 / -1;
  }
  .excerpt.long {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    white-space: normal;
  }
  .where {
    margin-right: 0.45rem;
    color: var(--text-soft);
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
  /* L'étoile prend la place de la date au survol : rien ne s'ajoute au repos. */
  .pin {
    position: absolute;
    top: calc(var(--item-pad) - 0.25rem);
    right: 0.35rem;
    opacity: 0;
  }
  .pin.pinned {
    background: transparent;
    color: var(--warning);
  }
  .item-row:hover .pin,
  .pin:focus-visible {
    opacity: 1;
  }
  .item-row:hover time,
  .item-row:has(.pin:focus-visible) time {
    visibility: hidden;
  }

  .selbar strong {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
    height: 38px;
    padding: 0 0.6rem 0.4rem calc(0.6rem + 10px + 0.65rem);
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
