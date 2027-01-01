<script lang="ts">
  /**
   * Palette de commandes (Ctrl/Cmd+K) : un seul endroit pour retrouver une
   * note (moteur FTS5 du backend, extraits surlignés) et lancer une action.
   * Les résultats sont annoncés au lecteur d'écran ; flèches, Entrée, Échap.
   */
  import { onMount, tick, untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import { api } from '../api/client';
  import type { SearchHit } from '../api/types';
  import { focusMode, paletteOpen, settingsOpen } from '../stores/ui';
  import { theme, setThemePref } from '../stores/appTheme';
  import {
    allTags,
    covers,
    createNote,
    openView,
    exportAllNotes,
    folders,
    goTo,
    notes,
    selectNote,
    selectedNote
  } from '../stores/workspace';
  import { openAttachmentViewer } from '../stores/files';
  import { snippetParts } from '../utils/format';
  import { startReview } from '../stores/review';
  import { openGuide } from '../stores/guide';
  import { importOpen, shareDialog, templateDialog } from '../stores/ui';
  import { tr, trn } from '../i18n.ts';

  const GROUPS = { note: tr('Notes'), folder: tr('Folders'), tag: tr('Tags'), action: tr('Actions') } as const;

  type Item = {
    id: string;
    kind: keyof typeof GROUPS;
    icon: string;
    label: string;
    /** Dossier de la note ou dossier lui-même : donne le carré de couleur. */
    folderId?: string | null;
    hint?: string;
    hit?: SearchHit;
    run: () => void;
  };

  let query = $state('');
  let hits = $state.raw<SearchHit[]>([]);
  /** Ce que `hits` répond : on ne dit « aucun résultat » qu'après avoir cherché. */
  let searched = $state('');
  let active = $state(0);
  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLUListElement | null>(null);
  let busy = false;

  function close(): void {
    paletteOpen.set(false);
  }

  function pick(run: () => void): void {
    close();
    run();
  }

  const actions: Item[] = [
    { id: 'new', kind: 'action', icon: 'plus', label: tr('New note'), hint: 'Ctrl N', run: () => void createNote() },
    { id: 'review', kind: 'action', icon: 'layers', label: tr('Start a review'), run: () => void startReview() },
    { id: 'home', kind: 'action', icon: 'home', label: tr('Go to Home'), run: () => void goTo('home') },
    ...($selectedNote
      ? [{ id: 'focus', kind: 'action', icon: 'focus', label: tr('Toggle focus mode'), hint: 'Ctrl \\', run: () => focusMode.update((v) => !v) } satisfies Item]
      : []),
    {
      id: 'theme',
      kind: 'action',
      icon: 'moon',
      label: tr('Toggle light / dark theme'),
      run: () => setThemePref($theme.theme === 'dark' ? 'light' : 'dark')
    },
    { id: 'settings', kind: 'action', icon: 'settings', label: tr('Open settings'), hint: 'Ctrl ,', run: () => settingsOpen.set(true) },
    { id: 'template', kind: 'action', icon: 'layout', label: tr('New folder from a template…'), run: () => templateDialog.set({ parentId: null }) },
    { id: 'cards', kind: 'action', icon: 'layers', label: tr('See all the cards'), run: () => void goTo('review') },
    { id: 'tasks', kind: 'action', icon: 'check-square', label: tr('See the tasks of all notes'), run: () => void goTo('tasks') },
    { id: 'files', kind: 'action', icon: 'paperclip', label: tr('Browse attachments'), run: () => void goTo('files') },
    { id: 'share', kind: 'action', icon: 'share', label: tr('Share notes offline…'), run: () => shareDialog.set({ scope: $selectedNote ? 'note' : 'all', id: $selectedNote?.id ?? '' }) },
    { id: 'import', kind: 'action', icon: 'upload', label: tr('Import notes…'), run: () => importOpen.set(true) },
    { id: 'guide', kind: 'action', icon: 'notes', label: tr('Open the getting started guide'), run: () => openGuide() },
    { id: 'export', kind: 'action', icon: 'download', label: tr('Export all notes'), run: () => void exportAllNotes() }
  ];

  const norm = (s: string): string =>
    s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const items = $derived.by<Item[]>(() => {
    const q = norm(query.trim());
    const out: Item[] = [];

    if (!q) {
      const recent = [...$notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
      for (const n of recent) {
        out.push({ id: `n-${n.id}`, kind: 'note', icon: 'notes', label: n.title || tr('Untitled'), folderId: n.folderId, run: () => void selectNote(n.id) });
      }
      return [...out, ...actions];
    }

    // « # » demande une étiquette : elles passent alors devant les notes.
    const hash = q.startsWith('#');
    const name = hash ? q.slice(1) : q;
    const tags: Item[] = $allTags
      .filter(({ tag }) => (hash ? norm(tag).startsWith(name) : norm(tag).includes(name)))
      .map(({ tag, count }) => ({
        id: `t-${tag}`,
        kind: 'tag',
        icon: 'hash',
        label: tag,
        hint: trn(count, '{n} note', '{n} notes'),
        run: () => openView({ kind: 'tag', tag })
      }));
    if (hash) out.push(...tags);

    const byId = new Map($notes.map((n) => [n.id, n]));
    // Au-delà, on précise sa recherche plutôt que de faire défiler.
    for (const h of hits.slice(0, 40)) {
      const n = byId.get(h.noteId);
      if (!n) continue;
      out.push({
        // Une note peut sortir deux fois : par son texte, puis par son fichier.
        id: `n-${h.noteId}-${h.attachmentId ?? ''}`,
        kind: 'note',
        icon: 'notes',
        label: n.title || tr('Untitled'),
        folderId: n.folderId,
        hit: h,
        run: () => void openHit(h)
      });
    }
    for (const f of $folders) {
      if (norm(f.name).includes(q)) {
        out.push({
          id: `f-${f.id}`,
          kind: 'folder',
          icon: 'folder',
          label: f.name,
          folderId: f.id,
          run: () => openView({ kind: 'folder', folderId: f.id })
        });
      }
    }
    if (!hash) out.push(...tags);
    for (const a of actions) if (norm(a.label).includes(q)) out.push(a);
    return out;
  });

  /** Trouvée par un fichier joint : la note s'ouvre avec ce fichier par-dessus. */
  async function openHit(hit: SearchHit): Promise<void> {
    const find = searched;
    await selectNote(hit.noteId);
    if (hit.attachmentId) await openAttachmentViewer(hit.attachmentId, undefined, find);
  }

  /** Une recherche à la fois : la suivante part avec le dernier texte tapé. */
  async function search(): Promise<void> {
    if (busy) return;
    busy = true;
    for (let q = query.trim(); q && q !== searched; q = query.trim()) {
      hits = await api.searchNotes(q).catch(() => []);
      searched = q;
    }
    busy = false;
  }
  $effect(() => {
    const q = query.trim();
    active = 0;
    if (q) void untrack(search);
  });

  function move(delta: number): void {
    if (items.length === 0) return;
    active = (active + delta + items.length) % items.length;
    void tick().then(() => listEl?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = items[active];
      if (item) pick(item.run);
    } else if (event.key === 'k' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      // Le focus reste dans le champ : la navigation se fait aux flèches.
      event.preventDefault();
    }
  }

  onMount(() => {
    const restoreTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputEl?.focus();
    return () => restoreTo?.focus();
  });
</script>

<div class="overlay top" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label={tr('Search or run')}>
    <div class="field">
      <Icon name="search" size={17} />
      <input
        bind:this={inputEl}
        bind:value={query}
        onkeydown={onKeydown}
        placeholder={tr('Search for a note or a command…')}
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={items[active] ? `pal-${items[active].id}` : undefined}
        aria-label={tr('Search for a note or a command')}
        autocomplete="off"
        spellcheck="false"
      />
      <kbd>{tr('Esc')}</kbd>
    </div>

    <ul id="palette-list" role="listbox" bind:this={listEl}>
      {#each items as item, i (item.id)}
        {#if items[i - 1]?.kind !== item.kind}
          <li class="group" role="presentation">{GROUPS[item.kind]}</li>
        {/if}
        <!-- Combobox : le clavier est géré par le champ (flèches, Entrée),
             les options ne reçoivent jamais le focus. -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          id={`pal-${item.id}`}
          role="option"
          aria-selected={i === active}
          class:active={i === active}
          onmousemove={() => (active = i)}
          onclick={() => pick(item.run)}
        >
          {#if item.kind === 'action'}
            <Icon name={item.icon} size={16} />
          {:else if item.kind === 'tag'}
            <span class="ic hash" aria-hidden="true">#</span>
          {:else}
            <span class="ic"><i class="square" data-cover={item.folderId ? $covers.get(item.folderId) : undefined}></i></span>
          {/if}
          <span class="body">
            <span class="label">{item.label}</span>
            {#if item.hit?.excerpt || item.hit?.attachmentName}
              <span class="sub">
                {#if item.hit.attachmentName}<span class="from">{item.hit.attachmentName}</span>{/if}
                {#each snippetParts(item.hit.excerpt, 120) as part}{#if part.hit}<mark>{part.text}</mark
                    >{:else}{part.text}{/if}{/each}
              </span>
            {/if}
          </span>
          {#if item.kind === 'tag'}<span class="count">{item.hint}</span>{:else if item.hint}<kbd>{item.hint}</kbd>{/if}
        </li>
      {:else}
        <li class="none" role="presentation">
          {#if searched === query.trim()}{tr('No result for “{query}”.', { query: searched })}{:else}&nbsp;{/if}
        </li>
      {/each}
    </ul>
  </div>
</div>

<style>
  /* Ouverte au clavier, des dizaines de fois par jour : aucune animation. */
  .overlay.top,
  .dialog {
    animation: none;
  }
  .overlay.top {
    align-items: start;
    padding-top: 12vh;
  }
  .dialog {
    --dialog-w: 38rem;
    max-height: min(70vh, 36rem);
    overflow: hidden;
  }
  .field {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    height: 52px;
    flex-shrink: 0;
    padding: 0 1rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-faint);
  }
  input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--t-lg);
  }
  input::placeholder {
    color: var(--text-faint);
  }
  ul {
    margin: 0;
    padding: 0.4rem;
    list-style: none;
    overflow-y: auto;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    min-height: 36px;
    padding: 0.3rem 0.6rem;
    border-radius: var(--radius-sm);
    color: var(--text);
    cursor: pointer;
  }
  li > :global(svg) {
    flex-shrink: 0;
    color: var(--text-soft);
  }
  li.active {
    background: var(--hover);
  }
  li.group {
    min-height: 0;
    padding: 0.7rem 0.6rem 0.3rem;
    color: var(--text-faint);
    font-size: var(--t-xs);
    font-weight: 600;
    cursor: default;
  }
  li.group:first-child {
    padding-top: 0.3rem;
  }
  .ic {
    display: grid;
    place-items: center;
    width: 16px;
    flex-shrink: 0;
  }
  .hash,
  .count {
    color: var(--text-soft);
  }
  .count {
    font-size: var(--t-sm);
  }
  .body {
    flex: 1;
    min-width: 0;
    display: grid;
  }
  .label,
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sub {
    color: var(--text-soft);
    font-size: var(--t-sm);
  }
  .from {
    margin-right: 0.4rem;
    color: var(--text);
  }
  .sub :global(mark) {
    background: var(--mark-bg);
    color: inherit;
    border-radius: 3px;
    padding: 0 0.1em;
  }
  .none {
    justify-content: center;
    color: var(--text-soft);
    cursor: default;
    padding: 1.4rem;
  }
</style>
