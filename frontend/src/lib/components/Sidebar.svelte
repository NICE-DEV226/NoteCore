<script lang="ts">
  /**
   * Zone A — Barre latérale (cahier des charges §4.2)
   * Création de note, recherche (palette), vues, dossiers et leurs couleurs
   * (suppression sans perte de notes, §3.2), étiquettes. Repliée, c'est un rail :
   * les mêmes destinations, et une pastille par dossier.
   */
  import Icon from './Icon.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import NoteTemplates from './NoteTemplates.svelte';
  import Brand from './Brand.svelte';
  import Menu from './Menu.svelte';
  import { COVERS } from '../utils/covers';
  import {
    allTags,
    covers,
    createDailyNote,
    createFolder,
    createNote,
    expandedFolders,
    folderTree,
    moveFolder,
    moveNotesTo,
    toggleFolder,
    currentView,
    deleteFolder,
    folderError,
    folders,
    openView,
    setFolderColor,
    goTo,
    loaded,
    notes,
    renameFolder,
    restoreBackup,
    restorePreview,
    trashedNotes
  } from '../stores/workspace';
  import { dragging, folderPicker, page, paletteOpen, setSidebarRail, settingsOpen, sidebarRail, templateDialog } from '../stores/ui';
  import { canDropFolder, subtreeIds, visibleNodes } from '../utils/folders';
  import { reviewStats, startReview } from '../stores/review';
  import { noteTasks, openTasks } from '../stores/tasks';
  import { theme, setThemePref } from '../stores/appTheme';
  import { formatFullDate } from '../utils/format';
  import type { RestorePreview, View } from '../api/types';

  let creatingFolder = $state(false);
  /** Dossier dans lequel on crée (null = racine). */
  let creatingParent = $state<string | null>(null);
  let newFolderName = $state('');
  let folderPendingDelete = $state<string | null>(null);
  let editingFolderId = $state<string | null>(null);
  let folderEditName = $state('');
  let noteTemplatesOpen = $state(false);

  let folderInput = $state<HTMLInputElement | null>(null);
  let folderRenameInput = $state<HTMLInputElement | null>(null);

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  /** Identité de la sauvegarde, présentée avant l'écrasement des données. */
  function describeBackup(preview: RestorePreview): string {
    const parts: string[] = [];
    if (preview.createdAt) parts.push(`créée le ${formatFullDate(preview.createdAt)}`);
    if (preview.notes > 0) parts.push(`${preview.notes} note${preview.notes > 1 ? 's' : ''}`);
    return parts.length > 0 ? ` (${parts.join(', ')})` : '';
  }

  const inList = $derived($page === 'notes');
  const folderActive = (id: string): boolean => inList && $currentView.kind === 'folder' && $currentView.folderId === id;
  const tagActive = (tag: string): boolean => inList && $currentView.kind === 'tag' && $currentView.tag === tag;
  /** Les plus utilisées, toujours de A à Z ; celle qu'on regarde reste visible. */
  const FEW_TAGS = 7;
  let everyTag = $state(false);
  const shownTags = $derived.by(() => {
    if (everyTag || $allTags.length <= FEW_TAGS) return $allTags;
    const few = new Set([...$allTags].sort((a, b) => b.count - a.count).slice(0, FEW_TAGS));
    return $allTags.filter((t) => few.has(t) || tagActive(t.tag));
  });
  const notesActive = $derived(inList && $currentView.kind !== 'folder' && $currentView.kind !== 'tag');

  const toReview = $derived(($reviewStats?.due ?? 0) + ($reviewStats?.new ?? 0));
  /** L'entrée n'apparaît que si des notes contiennent des cases à cocher. */
  const hasTasks = $derived($noteTasks.length > 0 || $page === 'tasks');
  const roots = $derived($folderTree.map((n) => n.folder));

  /** Dans le dossier ouvert, sinon sans dossier. */
  function newNote(): void {
    void createNote(inList && $currentView.kind === 'folder' ? $currentView.folderId : null);
  }

  function startCreateFolder(parentId: string | null = null) {
    creatingParent = parentId;
    if (parentId) expandedFolders.update((set) => new Set(set).add(parentId));
    creatingFolder = true;
    newFolderName = '';
    folderError.set(null);
    setTimeout(() => folderInput?.focus(), 0);
  }

  async function submitFolder() {
    const name = newFolderName.trim();
    if (!name) {
      creatingFolder = false;
      newFolderName = '';
      return;
    }
    // En cas d'échec, le champ reste ouvert et l'erreur s'affiche dessous :
    // la saisie n'est pas perdue et l'erreur n'est pas confondue avec un
    // problème d'enregistrement de la note ouverte.
    if (await createFolder(name, creatingParent)) {
      creatingFolder = false;
      newFolderName = '';
    } else {
      setTimeout(() => folderInput?.focus(), 0);
    }
  }

  function startRenameFolder(folderId: string, name: string): void {
    editingFolderId = folderId;
    folderEditName = name;
    folderError.set(null);
    setTimeout(() => folderRenameInput?.focus(), 0);
  }

  async function submitRenameFolder(): Promise<void> {
    const id = editingFolderId;
    const name = folderEditName.trim();
    if (!id || !name) {
      editingFolderId = null;
      folderEditName = '';
      return;
    }
    if (await renameFolder(id, name)) {
      editingFolderId = null;
      folderEditName = '';
    } else {
      setTimeout(() => folderRenameInput?.focus(), 0);
    }
  }

  function confirmDeleteFolder() {
    if (folderPendingDelete) void deleteFolder(folderPendingDelete);
    folderPendingDelete = null;
  }

  const visible = $derived(visibleNodes($folderTree, $expandedFolders));
  let dropTarget = $state<string | 'root' | null>(null);
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;

  /** Un dépôt est-il possible sur cette cible avec ce qui est glissé ? */
  function acceptsDrop(target: string | null): boolean {
    const d = $dragging;
    if (!d) return false;
    if (d.kind === 'notes') return true;
    return canDropFolder($folders, d.ids[0], target);
  }

  function onDragOver(e: DragEvent, target: string | null): void {
    if (!acceptsDrop(target)) return;
    e.preventDefault(); // autorise le dépôt
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    dropTarget = target ?? 'root';
  }

  function onDragEnterFolder(id: string): void {
    // Survoler un dossier replié un instant le déplie : on peut viser un sous-dossier.
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if ($dragging && !$expandedFolders.has(id)) toggleFolder(id);
    }, 650);
  }

  async function onDrop(e: DragEvent, target: string | null): Promise<void> {
    e.preventDefault();
    const d = $dragging;
    dropTarget = null;
    dragging.set(null);
    if (hoverTimer) clearTimeout(hoverTimer);
    if (!d || !acceptsDrop(target)) return;
    if (d.kind === 'notes') await moveNotesTo(d.ids, target);
    else await moveFolder(d.ids[0], target);
  }

  function startDragFolder(e: DragEvent, id: string): void {
    e.dataTransfer?.setData('application/x-notecore-folder', id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    dragging.set({ kind: 'folder', ids: [id] });
  }

  function endDrag(): void {
    dragging.set(null);
    dropTarget = null;
    if (hoverTimer) clearTimeout(hoverTimer);
  }

  /** Déplacer un dossier sans glisser-déposer : sélecteur de destination. */
  function pickDestination(id: string, name: string): void {
    const blocked = [...subtreeIds($folders, id)];
    const current = $folders.find((f) => f.id === id)?.parentId ?? null;
    folderPicker.set({
      title: `Déplacer « ${name} » dans…`,
      exclude: blocked,
      current,
      rootLabel: 'Racine (aucun dossier parent)',
      onpick: (target) => void moveFolder(id, target)
    });
  }

  function toggleTheme(): void {
    setThemePref($theme.theme === 'dark' ? 'light' : 'dark');
  }
</script>

<aside class="sidebar ink" class:rail={$sidebarRail}>
  {#if $sidebarRail}
    <button class="rail-btn brand-btn" title="Déplier la barre latérale (Ctrl+B)" aria-label="Déplier la barre latérale" onclick={() => setSidebarRail(false)}>
      <Brand size={30} markOnly />
    </button>
    <button class="rail-btn create" title="Nouvelle note (Ctrl+N)" aria-label="Nouvelle note" onclick={newNote}>
      <Icon name="plus" size={17} stroke={2.2} />
    </button>
    <button class="rail-btn" title="Rechercher (Ctrl+K)" aria-label="Rechercher" onclick={() => paletteOpen.set(true)}>
      <Icon name="search" size={17} />
    </button>
    <button class="rail-btn" class:active={$page === 'home'} title="Accueil" aria-label="Accueil" onclick={() => void goTo('home')}>
      <Icon name="home" size={17} />
    </button>
    <button class="rail-btn" class:active={notesActive} title="Notes" aria-label="Notes" onclick={() => openView({ kind: 'all' })}>
      <Icon name="notes" size={17} />
    </button>
    {#if hasTasks}
      <button class="rail-btn" class:active={$page === 'tasks'} title={`Tâches — ${$openTasks.tasks} à faire`} aria-label={`Tâches, ${$openTasks.tasks} à faire`} onclick={() => void goTo('tasks')}>
        <Icon name="check-square" size={17} />
      </button>
    {/if}
    <button class="rail-btn" title={`Réviser — ${toReview} à voir`} aria-label={`Réviser, ${toReview} à voir`} onclick={() => void startReview()}>
      <Icon name="layers" size={17} />
      {#if toReview > 0}<span class="pip"></span>{/if}
    </button>
    <div class="rail-covers">
      {#each roots as f (f.id)}
        <button
          class="rail-cover"
          class:active={folderActive(f.id)}
          class:drop={dropTarget === f.id}
          data-cover={$covers.get(f.id)}
          title={f.name}
          aria-label={f.name}
          ondragover={(e) => onDragOver(e, f.id)}
          ondragleave={() => (dropTarget = null)}
          ondrop={(e) => void onDrop(e, f.id)}
          onclick={() => openView({ kind: 'folder', folderId: f.id })}>{[...f.name][0]?.toUpperCase()}</button
        >
      {/each}
    </div>
    <button class="rail-btn" class:active={$page === 'files'} title="Fichiers joints" aria-label="Fichiers joints" onclick={() => void goTo('files')}>
      <Icon name="paperclip" size={17} />
    </button>
    <button class="rail-btn" class:active={$page === 'trash'} title="Corbeille" aria-label="Corbeille" onclick={() => void goTo('trash')}>
      <Icon name="trash" size={17} />
    </button>
    <button class="rail-btn" title="Paramètres (Ctrl+,)" aria-label="Paramètres" onclick={() => settingsOpen.set(true)}>
      <Icon name="settings" size={17} />
    </button>
  {:else if !$loaded}
    <p class="loading">Chargement…</p>
  {:else}
    <div class="brand">
      <Brand size={28} />
      <button class="icon-btn sm" title="Replier la barre latérale (Ctrl+B)" aria-label="Replier la barre latérale" onclick={() => setSidebarRail(true)}>
        <Icon name="panel-left" size={16} />
      </button>
    </div>

    <div class="top">
      <div class="create">
        <button class="btn primary new-note" title="Nouvelle note (Ctrl+N)" aria-keyshortcuts="Control+N Meta+N" onclick={newNote}>
          <Icon name="plus" size={16} stroke={2.2} />
          Nouvelle note
        </button>
        <Menu label="Autres façons de créer une note" class="btn primary more" align="end">
          {#snippet trigger()}<Icon name="chevron-down" size={15} />{/snippet}
          <button role="menuitem" onclick={() => void createDailyNote()}><Icon name="clock" /> Note du jour</button>
          <button role="menuitem" onclick={() => (noteTemplatesOpen = true)}><Icon name="layout" /> À partir d'un modèle</button>
        </Menu>
      </div>
      <button class="finder" title="Rechercher et exécuter des commandes" aria-keyshortcuts="Control+K Meta+K" onclick={() => paletteOpen.set(true)}>
        <Icon name="search" size={15} />
        <span>Rechercher</span>
        <kbd>{isMac ? '⌘' : 'Ctrl'} K</kbd>
      </button>
    </div>

    <div class="scroll">
      <nav aria-label="Navigation">
        <button class="nav-item" class:active={$page === 'home'} aria-current={$page === 'home' ? 'page' : undefined} onclick={() => void goTo('home')}>
          <Icon name="home" />
          <span class="nav-label">Accueil</span>
        </button>
        <button class="nav-item" class:active={notesActive} aria-current={notesActive ? 'page' : undefined} onclick={() => openView({ kind: 'all' })}>
          <Icon name="notes" />
          <span class="nav-label">Notes</span>
          <span class="count">{$notes.length}</span>
        </button>
        {#if hasTasks}
          <button class="nav-item" class:active={$page === 'tasks'} aria-current={$page === 'tasks' ? 'page' : undefined} onclick={() => void goTo('tasks')}>
            <Icon name="check-square" />
            <span class="nav-label">Tâches</span>
            {#if $openTasks.tasks > 0}<span class="count">{$openTasks.tasks}</span>{/if}
          </button>
        {/if}
        <button class="nav-item" title="Lancer une révision" onclick={() => void startReview()}>
          <Icon name="layers" />
          <span class="nav-label">Réviser</span>
          {#if toReview > 0}<span class="due" aria-label="cartes à voir">{toReview}</span>{/if}
        </button>
      </nav>

      <section aria-label="Dossiers">
        <div
          class="section-head"
          class:drop={dropTarget === 'root'}
          role="presentation"
          ondragover={(e) => onDragOver(e, null)}
          ondragleave={() => (dropTarget = dropTarget === 'root' ? null : dropTarget)}
          ondrop={(e) => void onDrop(e, null)}
        >
          <h2>{$dragging ? 'Déposer ici : sans dossier' : 'Dossiers'}</h2>
          <Menu label="Ajouter un dossier" class="icon-btn sm" align="end">
            {#snippet trigger()}<Icon name="plus" size={15} stroke={2} />{/snippet}
            <button role="menuitem" onclick={() => startCreateFolder(null)}><Icon name="folder" /> Nouveau dossier</button>
            <button role="menuitem" onclick={() => templateDialog.set({ parentId: null })}><Icon name="layout" /> À partir d'un modèle…</button>
          </Menu>
        </div>

        {#if creatingFolder && creatingParent === null}
          {@render folderField('Nom du dossier', 'Nom du nouveau dossier', 0)}
        {/if}

        <ul role="tree" aria-label="Arborescence des dossiers">
          {#each visible as node (node.folder.id)}
            {@const folder = node.folder}
            {@const open = $expandedFolders.has(folder.id)}
            <li
              role="treeitem"
              aria-selected={folderActive(folder.id)}
              aria-expanded={node.children.length > 0 ? open : undefined}
              aria-level={node.depth + 1}
            >
              {#if editingFolderId === folder.id}
                <input
                  class="folder-input"
                  style:margin-left="{node.depth}rem"
                  bind:this={folderRenameInput}
                  bind:value={folderEditName}
                  aria-label={`Renommer le dossier ${folder.name}`}
                  onkeydown={(e) => {
                    if (e.key === 'Enter') void submitRenameFolder();
                    if (e.key === 'Escape') {
                      editingFolderId = null;
                      folderEditName = '';
                    }
                  }}
                  onblur={() => void submitRenameFolder()}
                />
              {:else}
                <div
                  class="node"
                  class:active={folderActive(folder.id)}
                  class:drop={dropTarget === folder.id}
                  style:padding-left="{node.depth}rem"
                  role="presentation"
                  draggable="true"
                  ondragstart={(e) => startDragFolder(e, folder.id)}
                  ondragend={endDrag}
                  ondragover={(e) => onDragOver(e, folder.id)}
                  ondragenter={() => onDragEnterFolder(folder.id)}
                  ondragleave={() => (dropTarget = dropTarget === folder.id ? null : dropTarget)}
                  ondrop={(e) => void onDrop(e, folder.id)}
                >
                  <button
                    class="twisty"
                    class:hidden={node.children.length === 0}
                    tabindex="-1"
                    aria-label={open ? 'Replier' : 'Déplier'}
                    onclick={() => toggleFolder(folder.id)}
                  >
                    <Icon name={open ? 'chevron-down' : 'chevron-right'} size={13} stroke={2.2} />
                  </button>
                  <button
                    class="nav-item folder"
                    aria-current={folderActive(folder.id) ? 'page' : undefined}
                    onclick={() => openView({ kind: 'folder', folderId: folder.id })}
                    ondblclick={() => startRenameFolder(folder.id, folder.name)}
                    title={`${folder.name} — glissez des notes ici pour les ranger`}
                  >
                    {#if node.depth === 0 || folder.color}<span class="square" data-cover={$covers.get(folder.id)}></span>{/if}
                    <span class="nav-label">{folder.name}</span>
                    <span class="count">{node.total}</span>
                  </button>
                  <span class="row-menu">
                    <Menu label={`Actions sur ${folder.name}`} class="icon-btn sm" align="end">
                      {#snippet trigger()}<Icon name="more" size={16} />{/snippet}
                      <div class="colors" role="group" aria-label="Couleur du dossier">
                        {#each COVERS as c (c)}
                          <button
                            role="menuitemradio"
                            class="color"
                            data-cover={c}
                            aria-checked={$covers.get(folder.id) === c}
                            aria-label={c}
                            title={c[0].toUpperCase() + c.slice(1)}
                            onclick={() => void setFolderColor(folder.id, c)}
                          ></button>
                        {/each}
                      </div>
                      <hr />
                      <button role="menuitem" onclick={() => startCreateFolder(folder.id)}><Icon name="folder-plus" /> Nouveau sous-dossier</button>
                      <button role="menuitem" onclick={() => templateDialog.set({ parentId: folder.id })}><Icon name="layout" /> Ajouter une structure…</button>
                      <button role="menuitem" onclick={() => startRenameFolder(folder.id, folder.name)}><Icon name="edit" /> Renommer</button>
                      <button role="menuitem" onclick={() => pickDestination(folder.id, folder.name)}><Icon name="move" /> Déplacer dans…</button>
                      <hr />
                      <button role="menuitem" class="danger" onclick={() => (folderPendingDelete = folder.id)}><Icon name="trash" /> Supprimer le dossier</button>
                    </Menu>
                  </span>
                </div>
              {/if}

              {#if creatingFolder && creatingParent === folder.id}
                {@render folderField(`Sous-dossier de ${folder.name}`, `Nom du nouveau sous-dossier de ${folder.name}`, node.depth + 1)}
              {/if}
            </li>
          {/each}
          {#if $folders.length === 0 && !creatingFolder}
            <li class="list-empty">Aucun dossier. Ajoutez-en un avec +.</li>
          {/if}
        </ul>

        {#if $folderError}
          <p class="folder-error" role="alert">
            <span>{$folderError}</span>
            <button class="icon-btn sm" title="Masquer le message" aria-label="Masquer le message" onclick={() => folderError.set(null)}>
              <Icon name="x" size={12} />
            </button>
          </p>
        {/if}
      </section>

      {#if $allTags.length > 0}
        <section aria-label="Étiquettes">
          <div class="section-head"><h2>Étiquettes</h2></div>
          <ul>
            {#each shownTags as { tag, count } (tag)}
              <li>
                <button class="nav-item tag" class:active={tagActive(tag)} aria-current={tagActive(tag) ? 'page' : undefined} onclick={() => openView({ kind: 'tag', tag })}>
                  <span class="hash" aria-hidden="true">#</span>
                  <span class="nav-label">{tag}</span>
                  <span class="count">{count}</span>
                </button>
              </li>
            {/each}
          </ul>
          {#if $allTags.length > FEW_TAGS}
            <button class="nav-item tag more-tags" aria-expanded={everyTag} onclick={() => (everyTag = !everyTag)}>
              {everyTag ? 'Seulement les plus utilisées' : `Voir les ${$allTags.length} étiquettes`}
            </button>
          {/if}
        </section>
      {/if}
    </div>

    <div class="footer">
      <button class="nav-item" class:active={$page === 'files'} aria-current={$page === 'files' ? 'page' : undefined} onclick={() => void goTo('files')}>
        <Icon name="paperclip" />
        <span class="nav-label">Fichiers joints</span>
      </button>
      <button class="nav-item" class:active={$page === 'trash'} aria-current={$page === 'trash' ? 'page' : undefined} onclick={() => void goTo('trash')}>
        <Icon name="trash" />
        <span class="nav-label">Corbeille</span>
        {#if $trashedNotes.length > 0}<span class="count">{$trashedNotes.length}</span>{/if}
      </button>
      <div class="last">
        <button class="nav-item" title="Paramètres (Ctrl+,)" onclick={() => settingsOpen.set(true)}>
          <Icon name="settings" />
          <span class="nav-label">Paramètres</span>
        </button>
        <button
          class="icon-btn"
          onclick={toggleTheme}
          title={$theme.theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
          aria-label="Basculer le thème"
        >
          <Icon name={$theme.theme === 'dark' ? 'sun' : 'moon'} />
        </button>
      </div>
    </div>
  {/if}
</aside>

{#snippet folderField(placeholder: string, label: string, depth: number)}
  <input
    class="folder-input"
    style:margin-left="{depth}rem"
    bind:this={folderInput}
    bind:value={newFolderName}
    {placeholder}
    aria-label={label}
    onkeydown={(e) => {
      if (e.key === 'Enter') void submitFolder();
      if (e.key === 'Escape') {
        creatingFolder = false;
        newFolderName = '';
      }
    }}
    onblur={() => void submitFolder()}
  />
{/snippet}

{#if noteTemplatesOpen}
  <NoteTemplates onclose={() => (noteTemplatesOpen = false)} />
{/if}

{#if folderPendingDelete}
  <ConfirmDialog
    title="Supprimer ce dossier ?"
    message="Rien n'est supprimé : les notes et les sous-dossiers de ce dossier remontent d'un niveau, dans le dossier qui le contient (ou à la racine)."
    confirmLabel="Supprimer le dossier"
    onconfirm={confirmDeleteFolder}
    oncancel={() => (folderPendingDelete = null)}
  />
{/if}

{#if $restorePreview}
  <ConfirmDialog
    title="Restaurer cette sauvegarde ?"
    message={`La sauvegarde « ${$restorePreview.name} »${describeBackup($restorePreview)} remplacera toutes vos données actuelles. Une copie de sécurité de vos données actuelles est conservée automatiquement. Cette action ne peut pas être annulée.`}
    confirmLabel="Restaurer"
    onconfirm={() => void restoreBackup()}
    oncancel={() => restorePreview.set(null)}
  />
{/if}

<style>
  .sidebar {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--sidebar-bg);
  }
  .loading {
    padding: 1.2rem;
    color: var(--text-soft);
  }
  .brand {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.9rem 0.75rem 0.75rem 1rem;
  }
  .top {
    display: grid;
    gap: 0.5rem;
    padding: 0 0.75rem 0.9rem;
  }
  .create {
    display: flex;
    gap: 1px;
  }
  .create .new-note {
    flex: 1;
    justify-content: flex-start;
    padding: 0 0.7rem;
    border-radius: var(--radius) 0 0 var(--radius);
  }
  .create :global(.btn.more) {
    width: 32px;
    padding: 0;
    border-radius: 0 var(--radius) var(--radius) 0;
  }
  .finder {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    height: 32px;
    padding: 0 0.4rem 0 0.7rem;
    border: none;
    border-radius: var(--radius);
    background: var(--input-bg);
    color: var(--text-soft);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .finder:hover {
    color: var(--text);
  }
  .finder span {
    flex: 1;
  }
  .finder kbd {
    border: none;
    background: transparent;
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    padding: 0 0.5rem 0.75rem;
  }
  nav {
    display: grid;
    gap: 1px;
  }
  .nav-item {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    min-width: 0;
    height: var(--nav-h);
    padding: 0 0.55rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .nav-item:hover {
    background: var(--hover);
    color: var(--text);
  }
  .nav-item.active,
  .node.active .nav-item {
    background: var(--active);
    color: var(--text);
    font-weight: 600;
  }
  .nav-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .count {
    color: var(--text-soft);
    font-size: var(--t-xs);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
  .due {
    min-width: 1.4rem;
    padding: 0 0.35rem;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--on-accent);
    font-size: var(--t-xs);
    font-weight: 650;
    line-height: 1.25rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  section {
    margin-top: 1.25rem;
  }
  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 26px;
    margin-bottom: 0.15rem;
    padding: 0 0.25rem 0 0.55rem;
    border-radius: var(--radius-sm);
  }
  h2 {
    margin: 0;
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
  .node {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
    border-radius: var(--radius-sm);
  }
  .node.drop,
  .section-head.drop,
  .rail-cover.drop {
    outline: 2px solid var(--accent-text);
    outline-offset: -2px;
    background: var(--accent-soft);
  }
  .twisty {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 18px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--text-faint);
    cursor: pointer;
  }
  .twisty:hover {
    color: var(--text);
  }
  .twisty.hidden {
    visibility: hidden;
  }
  .node .nav-item {
    flex: 1;
    padding-left: 0.4rem;
  }
  .node:hover .nav-item,
  .node:focus-within .nav-item {
    padding-right: 2rem;
  }
  .node:hover .count,
  .node:focus-within .count {
    display: none;
  }
  .row-menu {
    position: absolute;
    right: 0.25rem;
    opacity: 0;
  }
  .node:hover .row-menu,
  .node:focus-within .row-menu {
    opacity: 1;
  }
  .colors {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 4px;
    padding: 0.35rem 0.4rem;
  }
  .colors .color {
    width: 20px;
    min-height: 20px;
    height: 20px;
    padding: 0;
    border-radius: 5px;
    background: color-mix(in oklab, var(--cover) 72%, white);
  }
  .colors .color:hover,
  .colors .color:focus-visible {
    background: color-mix(in oklab, var(--cover) 72%, white);
    outline: 2px solid var(--text-soft);
    outline-offset: 1px;
  }
  .colors .color[aria-checked='true'] {
    outline: 2px solid var(--text);
    outline-offset: 1px;
  }

  .list-empty {
    padding: 0.2rem 0.55rem;
    color: var(--text-soft);
    font-size: var(--t-sm);
    line-height: 1.45;
  }
  .folder-input {
    width: 100%;
    height: 30px;
    margin-bottom: 2px;
    padding: 0 0.6rem;
    border: 1px solid var(--accent-text);
    border-radius: var(--radius-sm);
    outline: none;
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .folder-error {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.4rem;
    margin: 0.4rem 0 0;
    padding: 0.45rem 0.6rem;
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
    font-size: var(--t-sm);
    line-height: 1.4;
  }

  /* Même ligne que les dossiers : le dièse tombe sous leur repère de couleur. */
  .tag {
    padding-left: calc(18px + 0.4rem);
  }
  .hash {
    flex-shrink: 0;
    width: 10px;
    color: var(--text-faint);
    text-align: center;
  }
  .more-tags {
    color: var(--text-faint);
    font-size: var(--t-sm);
  }

  .footer {
    display: grid;
    gap: 1px;
    padding: 0.5rem;
    border-top: 1px solid var(--border);
  }
  .last {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  /* --- rail ------------------------------------------------------------- */
  .rail {
    align-items: center;
    gap: 2px;
    padding: 0.65rem 0;
  }
  .rail-btn {
    position: relative;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--text-soft);
    cursor: pointer;
  }
  .rail-btn:hover {
    background: var(--hover);
    color: var(--text);
  }
  .rail-btn.active {
    background: var(--active);
    color: var(--text);
  }
  .rail-btn.create {
    margin: 0.4rem 0;
    background: var(--accent);
    color: var(--on-accent);
  }
  .rail-btn.create:hover {
    background: var(--accent-strong);
  }
  .pip {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 8px;
    height: 8px;
    border: 1.5px solid var(--sidebar-bg);
    border-radius: 2px;
    box-sizing: content-box;
    background: var(--accent-text);
  }
  .rail-covers {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    width: 100%;
    margin-top: 0.6rem;
    padding: 4px 0;
    overflow-y: auto;
    scrollbar-width: none;
  }
  .rail-cover {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 6px;
    background: var(--cover);
    color: var(--on-cover);
    font: inherit;
    font-size: var(--t-sm);
    font-weight: 700;
    cursor: pointer;
  }
  .rail-cover.active {
    outline: 2px solid var(--text);
    outline-offset: 2px;
  }
</style>
