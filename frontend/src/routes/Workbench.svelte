<script lang="ts">
  /**
   * Fenêtre principale : les trois zones du cahier des charges (§4.2).
   *   Zone A — barre latérale   Zone B — liste des notes   Zone C — éditeur
   * Porte aussi les raccourcis clavier globaux (cahier des charges §3.6) : créer,
   * rechercher et enregistrer une note.
   */
  import Sidebar from '../lib/components/Sidebar.svelte';
  import NoteList from '../lib/components/NoteList.svelte';
  import EditorPane from '../lib/components/EditorPane.svelte';
  import Icon from '../lib/components/Icon.svelte';
  import { fly } from 'svelte/transition';
  import SettingsDialog from '../lib/components/SettingsDialog.svelte';
  import CommandPalette from '../lib/components/CommandPalette.svelte';
  import ReviewSession from '../lib/components/ReviewSession.svelte';
  import Guide from '../lib/components/Guide.svelte';
  import AttachmentViewer from '../lib/components/AttachmentViewer.svelte';
  import ShareDialog from '../lib/components/ShareDialog.svelte';
  import ImportDialog from '../lib/components/ImportDialog.svelte';
  import FolderPickerDialog from '../lib/components/FolderPickerDialog.svelte';
  import FolderTemplateDialog from '../lib/components/FolderTemplateDialog.svelte';
  import SplitPane from '../lib/components/SplitPane.svelte';
  import { viewer } from '../lib/stores/files';
  import { onMount } from 'svelte';
  import { guideOpen, initGuide } from '../lib/stores/guide';
  import { reviewOpen } from '../lib/stores/review';
  import { createNote, flushSave, selectedNote, transferNotice } from '../lib/stores/workspace';
  import { api } from '../lib/api/client';
  import { focusMode, folderPicker, importOpen, page, paletteOpen, settingsOpen, shareDialog, templateDialog } from '../lib/stores/ui';
  import { splitNoteId, splitOpen } from '../lib/stores/workspace';
  import { updateApplying, updateDismissed, updateInfo, updateProgress, applyUpdate, checkAtStartup } from '../lib/stores/update';
  import { listCollapsed, setSidebarRail, sidebarRail } from '../lib/stores/ui';
  import { tr } from '../lib/i18n.ts';

  /**
   * Raccourcis globaux (cahier des charges §3.6). On ne réagit qu'à Ctrl/Cmd pour ne
   * jamais gêner la frappe : N (nouvelle note), K (palette de recherche),
   * S (enregistrer), \\ (concentration), « , » (paramètres). Un raccourci
   * sans modificateur reste réservé au texte.
   */
  // Premier lancement : le guide s'ouvre une fois, puis reste rouvrable.
  // La vérification de mise à jour est un appel unique, désactivable :
  // hors ligne, elle échoue sans rien afficher.
  onMount(() => {
    void initGuide();
    void checkAtStartup();
  });

  // Message affiché dans la bannière après une tentative d'installation
  // qui ne redémarre pas l'application (erreur, mode manuel, Windows).
  let applyMsg = $state('');

  async function installUpdate(): Promise<void> {
    const msg = await applyUpdate();
    if (msg) applyMsg = msg;
  }

  /** La concentration porte sur une note : sans note ouverte, l'application reste entière. */
  const focused = $derived($focusMode && $selectedNote !== null);
  const showList = $derived(!$listCollapsed && $page === 'notes');

  /** Ctrl+A hors d'un champ : le texte qu'on lit, jamais toute l'interface. */
  function selectAll(event: KeyboardEvent): void {
    const from = event.target;
    if (from instanceof HTMLInputElement || from instanceof HTMLTextAreaElement || (from instanceof HTMLElement && from.isContentEditable)) return;
    event.preventDefault();
    const dialog = document.querySelector('[aria-modal="true"]');
    const text = dialog ? dialog.querySelector('.viewer > .body') : document.querySelector('.md-preview');
    if (text) window.getSelection()?.selectAllChildren(text);
  }

  function handleShortcut(event: KeyboardEvent): void {
    // Échap referme le volet secondaire — le réflexe « annuler le scindage ».
    // Une boîte modale ouverte garde la priorité (ses propres Échap).
    if (event.key === 'Escape' && $splitOpen && !$focusMode) {
      if (!document.querySelector('[aria-modal="true"], dialog[open], [role="menu"]')) {
        splitNoteId.set(null);
      }
      return;
    }
    // Ctrl+B met en gras dans le texte : l'éditeur l'a déjà pris.
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
    if (event.key.toLowerCase() === 'a') return selectAll(event);
    // Une boîte modale ouverte capture l'attention : on lui laisse la main
    // (la palette referme elle-même sur Ctrl+K).
    if (document.querySelector('[aria-modal="true"]')) return;
    switch (event.key.toLowerCase()) {
      case 'n':
        event.preventDefault();
        void createNote();
        break;
      case 'k':
        event.preventDefault();
        paletteOpen.set(true);
        break;
      case '\\':
        event.preventDefault();
        if ($selectedNote) focusMode.update((v) => !v);
        break;
      case ',':
        event.preventDefault();
        settingsOpen.set(true);
        break;
      case 's':
        event.preventDefault();
        void flushSave();
        break;
      case 'b':
        // Convention éditeur : Ctrl+B replie/déplie la barre latérale.
        event.preventDefault();
        setSidebarRail(!$sidebarRail);
        break;
    }
  }
</script>

<svelte:window onkeydown={handleShortcut} />

<main
  class="workbench"
  class:focus={focused}
  class:rail={$sidebarRail}
  class:no-list={!showList}
>
  <Sidebar />
  {#if showList}<NoteList />{/if}
  <div class="editor-zone" class:split={$splitOpen && !$focusMode}>
    <EditorPane />
    {#if $splitOpen && !$focusMode}
      <SplitPane />
    {/if}
  </div>
</main>

{#if $paletteOpen}
  <CommandPalette />
{/if}

{#if $settingsOpen}
  <SettingsDialog />
{/if}

{#if $reviewOpen}
  <ReviewSession />
{/if}

{#if $guideOpen}
  <Guide />
{/if}

{#if $viewer}
  <AttachmentViewer />
{/if}

{#if $shareDialog}
  <ShareDialog />
{/if}

{#if $importOpen}
  <ImportDialog />
{/if}

{#if $templateDialog}
  <FolderTemplateDialog />
{/if}

{#if $folderPicker}
  <FolderPickerDialog />
{/if}

{#if $updateInfo && !$updateDismissed}
  <div class="notice update" role="status" transition:fly={{ y: 8, duration: 150 }}>
    <Icon name="download" size={14} />
    {#if $updateApplying}
      <span>{tr('Downloading and installing… {n}%', { n: $updateProgress ?? '…' })}</span>
    {:else if applyMsg}
      <span>{applyMsg}</span>
    {:else}
      <span>{tr('NoteCore {version} is available', { version: $updateInfo.latest })}</span>
      <button class="update-link" onclick={() => void installUpdate()}>{tr('Update now')}</button>
      <button class="update-link" onclick={() => void api.openExternal($updateInfo!.url)}>{tr('Release notes')}</button>
    {/if}
    {#if !$updateApplying}
      <button class="update-x" aria-label={tr('Hide')} onclick={() => { updateDismissed.set(true); applyMsg = ''; }}><Icon name="x" size={12} /></button>
    {/if}
  </div>
{/if}

{#if $transferNotice}
  <div
    class="notice"
    class:is-error={$transferNotice.kind === 'error'}
    role="status"
    transition:fly={{ y: 8, duration: 150 }}
  >
    <Icon name={$transferNotice.kind === 'error' ? 'alert' : 'check'} size={14} />
    {$transferNotice.text}
  </div>
{/if}

<style>
  .workbench {
    --side: 232px;
    display: grid;
    grid-template-columns: var(--side) minmax(15rem, 19rem) minmax(0, 1fr);
    height: 100vh;
    overflow: hidden;
  }
  .workbench.rail {
    --side: 52px;
  }
  .workbench.no-list {
    grid-template-columns: var(--side) minmax(0, 1fr);
  }

  /* Zone d'écriture : un ou deux volets quand le split-screen est ouvert. */
  .editor-zone {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    min-height: 0;
  }
  .editor-zone.split {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }

  /* Concentration : seule la zone d'écriture reste visible. */
  .workbench.focus {
    grid-template-columns: 1fr;
  }
  .workbench.focus > :global(aside.sidebar),
  .workbench.focus > :global(section.note-list) {
    display: none;
  }

  /* Message de résultat des opérations d'export / sauvegarde. */
  .notice {
    position: fixed;
    right: 1rem;
    bottom: 1rem;
    z-index: 200;
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    max-width: 26rem;
    padding: 0.55rem 0.9rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: var(--shadow-lg);
    color: var(--text);
    font-size: 0.84rem;
    overflow-wrap: anywhere;
  }
  .notice :global(svg) {
    flex: none;
    color: var(--success);
  }
  .notice.is-error {
    color: var(--danger);
    border-color: var(--danger-soft);
  }
  .notice.is-error :global(svg) {
    color: var(--danger);
  }
  .notice.update {
    bottom: 3.2rem;
  }
  .notice.update .update-link {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--accent-text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    padding: 0;
  }
  .notice.update .update-link:hover {
    text-decoration: underline;
  }
  .notice.update .update-x {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--text-faint);
    cursor: pointer;
    padding: 0.15rem;
    border-radius: var(--radius-sm);
    display: grid;
    place-items: center;
  }
  .notice.update .update-x:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
