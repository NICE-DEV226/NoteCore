<script lang="ts">
  /**
   * Zone C — Éditeur (cahier des charges §4.2)
   * Titre modifiable, éditeur Markdown, commandes de mise en forme
   * essentielles (§3.4), état de sauvegarde (§3.5), métadonnées
   * discrètes (dates §3.1, dossier §3.2, étiquettes).
   */
  import { tick } from 'svelte';
  import { get } from 'svelte/store';
  import Icon from './Icon.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import Dialog from './Dialog.svelte';
  import VersionHistory from './VersionHistory.svelte';
  import NoteLinks from './NoteLinks.svelte';
  import Home from './Home.svelte';
  import Files from './Files.svelte';
  import Cards from './Cards.svelte';
  import Tasks from './Tasks.svelte';
  import Trash from './Trash.svelte';
  import { openAttachmentViewer } from '../stores/files';
  import { readPdfs } from '../stores/pdfs';
  import EmptyState from './EmptyState.svelte';
  import MemorySquares from './MemorySquares.svelte';
  import Menu from './Menu.svelte';
  import TagInput from './TagInput.svelte';
  import LiveEditor, { type Look } from '../editor/live/LiveEditor.svelte';
  import CaretPanel, { type Panel } from '../editor/live/CaretPanel.svelte';
  import type { LineStyle, Target } from '../editor/live/edit';
  import type { Span } from '../editor/live/inline';
  import MarkdownPreview from '../editor/MarkdownPreview.svelte';
  import MindmapView from '../editor/MindmapView.svelte';
  import { EditorHistory } from '../editor/history';
  import {
    altText,
    attachmentSize,
    looksLikeImage,
    MAX_ATTACHMENT_BYTES,
    readFileAsBase64,
    stripAttachmentRefs
  } from '../utils/editorText';
  import { toggleNthTask } from '../utils/tasks';
  import { editorMode, focusMode, folderPicker, listCollapsed, openAt, page, shareDialog, type EditorMode } from '../stores/ui';
  import { display } from '../stores/display';
  import { acceptSuggestion, allTags, covers, createNote, currentView, inboxSuggestions, notes, splitNoteId, splitOpen } from '../stores/workspace';
  import { folderPath, pathLabel } from '../utils/folders';
  import { memory, startReview } from '../stores/review';
  import { recall } from '../utils/memory';
  import { backlinksFor, findNotes } from '../wiki';
  import { formatFullDate, formatRelative, countWords } from '../utils/format';
  import { api } from '../api/client';
  import type { Attachment, ReviewCounts } from '../api/types';
  import {
    deleteNote,
    exportSelectedNote,
    flushSave,
    missingNote,
    openTitle,
    openView,
    reloadData,
    retrySave,
    saveState,
    selectNote,
    selectedNote,
    updateNote,
    updateSelected,
    folders
  } from '../stores/workspace';
  import { tr, trn } from '../i18n.ts';

  /** Titre attribué par le backend à une note créée sans titre. */
  /** The backend names a new note in the language of the interface; both are recognised after a switch. */
  const DEFAULT_TITLES = ['Untitled', 'Sans titre'];

  const mode = $derived($editorMode);
  let editor = $state<LiveEditor | null>(null);
  let pendingDelete = $state(false);
  let versionsOpen = $state(false);
  let linksOpen = $state(false);

  const note = $derived($selectedNote);

  /** Notes vers lesquelles celle-ci peut mener. */
  const others = $derived($notes.filter((n) => n.id !== note?.id));

  /** Notes qui mènent à celle-ci, la dernière modifiée d'abord. */
  const incoming = $derived(note ? backlinksFor(note, $notes).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : []);

  /** En aperçu, le texte ne se modifie pas : rien à mettre en forme. */
  const editing = $derived(mode !== 'preview');

  const SAVE_LABELS: Record<string, string> = {
    saved: tr('Saved'),
    dirty: tr('Edited'),
    saving: tr('Saving…'),
    error: tr('Could not save')
  };

  // --- annulation / rétablissement ---------------------------------------
  // L'historique propre à l'éditeur vit dans editor/history.ts : l'annulation
  // native du champ ne couvre pas les modifications de la barre d'outils
  // (écriture programmatique) et ne survit pas au rendu piloté par le store.
  const history = new EditorHistory({
    noteId: () => note?.id ?? '',
    content: () => note?.content ?? '',
    apply: (value) => updateSelected({ content: value }),
    focus: (caret) => void tick().then(() => editor?.setCaret(caret))
  });

  /** Remplace le contenu en conservant une étape d'annulation. */
  function applyContent(next: string, group = false): void {
    history.applyContent(next, group);
  }

  /**
   * Modifie le contenu d'une note désignée. À employer après une attente :
   * l'utilisateur a pu en ouvrir une autre, qui ne doit pas être touchée.
   */
  function editContent(id: string, edit: (content: string) => string): void {
    if (note?.id === id) {
      applyContent(edit(note.content));
      return;
    }
    const target = get(notes).find((n) => n.id === id);
    if (target) updateNote(id, { content: edit(target.content) });
  }

  function undo(): void {
    history.undo();
  }

  function redo(): void {
    history.redo();
  }

  /** Mise en forme sous le curseur : sans symboles, c'est la barre qui la dit. */
  let look = $state.raw<Look>({ types: new Set(), style: 'text' });
  const STYLES: Array<{ value: LineStyle; label: string; class?: string; menu?: boolean }> = [
    { value: 'text', label: tr('Text'), menu: true },
    { value: 'h1', label: tr('Heading 1'), class: 'h1', menu: true },
    { value: 'h2', label: tr('Heading 2'), class: 'h2', menu: true },
    { value: 'h3', label: tr('Heading 3'), class: 'h3', menu: true },
    { value: 'bullet', label: tr('List') },
    { value: 'number', label: tr('Numbered list') },
    { value: 'task', label: tr('Checkbox') },
    { value: 'quote', label: tr('Quote') }
  ];

  // --- petite fenêtre sous le curseur : carte, lien ---
  let panel = $state.raw<{ panel: Panel; box: { left: number; top: number; bottom: number } } | null>(null);

  function openPanel(next: Panel): void {
    const box = editor?.caretBox(next.kind === 'span' ? next.span.from : undefined);
    if (box) panel = { panel: next, box };
  }

  function closePanel(refocus: boolean): void {
    panel = null;
    if (refocus) editor?.focus();
  }

  /** Des mots choisis : ils sont cachés. Rien de choisi : question et réponse. */
  function addCard(): void {
    const inside = editor?.spanAtCaret();
    if (inside?.type === 'cloze') return openPanel({ kind: 'span', span: inside });
    if (editor?.hasSelection()) {
      if (!editor.hideSelection()) attachNotice = tr('These words are already part of a card.');
      return;
    }
    openPanel({ kind: 'card' });
  }

  function startLink(): void {
    const inside = editor?.spanAtCaret();
    openPanel(inside && inside.type !== 'cloze' ? { kind: 'span', span: inside } : { kind: 'link' });
  }

  function addLink(target: Target): void {
    panel = null;
    editor?.link(target);
  }

  function editSpan(span: Span, value: string): void {
    const clean = value.trim().replace(/\s+/g, ' ');
    if (span.type === 'cloze') {
      const hint = clean.replaceAll('}}', '').replaceAll('::', ':');
      editor?.setSpanEnd(span, hint ? `::${hint}}}` : '}}');
    } else editor?.setSpanEnd(span, `](${clean.replaceAll('(', '%28').replaceAll(')', '%29').replaceAll(' ', '%20')})`);
  }

  /** Crée la note qu'un lien attendait, à côté de celle qui la cite. */
  async function createMissing(title: string): Promise<void> {
    missingNote.set(null);
    if (!(await createNote(note?.folderId ?? null, title))) return;
    await tick();
    editor?.focus();
  }

  function openSpan(span: Span): void {
    panel = null;
    if (span.type === 'wiki') void openTitle(span.data);
    else if (span.data.startsWith('attachment:')) void openAttachmentViewer(span.data.slice('attachment:'.length));
    else if (/^(https?:|mailto:)/i.test(span.data)) void api.openExternal(span.data);
  }

  /** Ajoute une référence de fichier : une image sur sa ligne, un lien dans la phrase. */
  function insertReference(text: string): void {
    // En aperçu, l'éditeur n'est pas là : en fin de note plutôt que perdu.
    if (!editor) return applyContent(note ? note.content + text : text);
    if (text.startsWith('!')) editor.insertBlock(text);
    else editor.insert(text);
  }

  const MODES: Array<{ value: EditorMode; label: string; icon: string; hint: string }> = [
    { value: 'edit', label: tr('Edit'), icon: 'edit', hint: tr('Write the note') },
    { value: 'split', label: tr('Markdown'), icon: 'columns', hint: tr('Source text on the left, formatted note on the right') },
    { value: 'preview', label: tr('Preview'), icon: 'eye', hint: tr('Read the formatted note') },
    { value: 'mindmap', label: tr('Mind map'), icon: 'mindmap', hint: tr('See the headings and lists as a diagram') }
  ];

  function setMode(next: EditorMode): void {
    editorMode.set(next);
    if (next === 'preview') void flushSave();
  }

  /** Volet secondaire : une autre note en lecture à côté de l'éditeur. */
  function toggleSplit(): void {
    if ($splitOpen) {
      splitNoteId.set(null);
      return;
    }
    // Pré-sélection : une autre note si possible — la même des deux
    // côtés n'apprend rien.
    const other = $notes.find((n) => n.id !== note?.id) ?? note;
    if (other) splitNoteId.set(other.id);
  }

  // --- cartes de révision (ADR-007) ---

  /** Les carrés de mémoire de cette note ; au-delà de seize, le nombre suffit. */
  const recalls = $derived.by(() => {
    const map = $memory;
    const id = note?.id;
    if (!map || !id) return [];
    const now = Date.now();
    const mine = map.cards.filter((c) => c.noteId === id);
    return mine.length <= 16 ? mine.map((c) => recall(map, c, now)) : [];
  });

  let cardInfo = $state<ReviewCounts | null>(null);
  $effect(() => {
    const id = note?.id;
    // Les cartes suivent le texte enregistré : on relit une fois la sauvegarde faite.
    if (!id || $saveState !== 'saved') return;
    let cancelled = false;
    api
      .reviewCount({ noteId: id })
      .then((info) => {
        if (!cancelled) cardInfo = info;
      })
      .catch(() => {
        if (!cancelled) cardInfo = null;
      });
    return () => {
      cancelled = true;
    };
  });

  // --- classement et proposition de dossier --------------------------------
  let dismissed = $state<Set<string>>(new Set());
  const proposal = $derived.by(() => {
    if (!note || note.folderId || dismissed.has(note.id)) return null;
    const top = $inboxSuggestions.get(note.id)?.[0];
    return top && top.confidence !== 'low' ? top : null;
  });

  /** Bascule une case à cocher depuis l'aperçu : le Markdown source est
   *  modifié (la case redevient `[ ]` ou `[x]`) et autosauvegardé. */
  function toggleTask(index: number): void {
    if (!note) return;
    const next = toggleNthTask(note.content, index);
    if (next !== null) applyContent(next);
  }

  // Ouverte depuis une tâche, la note se place dessus.
  $effect(() => {
    const target = $openAt;
    if (!target || note?.id !== target.noteId) return;
    const field = editor;
    if (field) void tick().then(() => field.setCaret(target.at));
    if (field || (mode !== 'edit' && mode !== 'split')) openAt.set(null);
  });

  const wordCount = $derived(note ? countWords(note.content) : 0);
  const readingMinutes = $derived(Math.max(1, Math.round(wordCount / 220)));

  async function onDelete() {
    if (!note) return;
    const id = note.id;
    pendingDelete = false;
    await deleteNote(id);
    // après suppression, une autre note peut prendre le relais
  }

  // --- pièces jointes locales (ADR-006) ---

  let imageInput = $state<HTMLInputElement | null>(null);
  let anyInput = $state<HTMLInputElement | null>(null);
  let titleEl = $state<HTMLTextAreaElement | null>(null);
  let attachNotice = $state('');
  let attachBusy = $state(false);

  /** Pièces jointes de la note ouverte, listées pour être supprimables :
   *  sans cette liste, une image importée puis retirée du texte
   *  resterait dans la base sans aucun moyen de la voir ni de l'enlever. */
  let attachments = $state<Attachment[]>([]);
  let attachmentError = $state('');
  let attachmentPendingDelete = $state<Attachment | null>(null);

  // Une note nouvellement créée (titre et contenu vides) reçoit le focus
  // sur son titre : la première frappe n'est jamais perdue (CDC §4.1).
  let lastFocusedNoteId = '';
  $effect(() => {
    const current = note;
    if (!current || current.id === lastFocusedNoteId) return;
    lastFocusedNoteId = current.id;
    // Le backend donne « Sans titre » à une note neuve : c'est ce titre par
    // défaut, et non un titre vide, qui désigne une note à peine créée.
    const title = current.title.trim();
    if ((title !== '' && !DEFAULT_TITLES.includes(title)) || current.content.trim() !== '') return;
    const active = document.activeElement;
    if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) return;
    void tick().then(() => {
      titleEl?.focus();
      titleEl?.select(); // la première frappe remplace le titre par défaut
    });
  });

  // Charge les pièces jointes à chaque changement de note sélectionnée.
  $effect(() => {
    const id = note?.id ?? '';
    attachmentError = '';
    if (!id) {
      attachments = [];
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const list = await api.listAttachments(id);
        if (!cancelled) attachments = list;
      } catch (err) {
        if (!cancelled) {
          attachmentError =
            err instanceof Error ? err.message : tr('The attachments could not be read.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  /** Importe des fichiers du PC comme pièces jointes de la note.
   *  En édition, la référence est insérée au curseur ; en aperçu, elle
   *  est ajoutée en fin de note et l'image apparaît aussitôt. */
  async function importFiles(files: File[], kind: 'image' | 'any'): Promise<void> {
    if (!note || files.length === 0) return;
    const id = note.id;

    attachNotice = '';
    attachBusy = true;
    try {
      for (const file of files) {
        if (kind === 'image' && !looksLikeImage(file)) {
          attachNotice = tr('“{name}” is not a recognized image.', { name: file.name });
          continue;
        }
        if (file.size > MAX_ATTACHMENT_BYTES) {
          attachNotice = tr('“{name}” is over the size limit (10 MiB).', { name: file.name });
          continue;
        }
        const dataBase64 = await readFileAsBase64(file);
        // Le type retenu vient du backend (empreinte binaire) : une image
        // importée est insérée comme image, jamais comme un simple lien.
        const att = await api.addAttachment(id, file.name, file.type, dataBase64);
        const snippet = att.mime.startsWith('image/')
          ? `![${altText(att.filename)}](attachment:${att.id})`
          : `[${altText(att.filename)}](attachment:${att.id})`;
        if (note?.id === id) {
          attachments = [...attachments, att];
          insertReference(snippet);
        } else {
          // Une autre note a été ouverte : la référence rejoint la fin de la bonne.
          editContent(id, (content) => content + snippet);
        }
      }
    } catch (err) {
      attachNotice = err instanceof Error ? err.message : tr('The attachment could not be added.');
    } finally {
      attachBusy = false;
      readPdfs();
    }
  }

  async function onFilesPicked(e: Event, kind: 'image' | 'any'): Promise<void> {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = ''; // permet de re-choisir le même fichier
    await importFiles(files, kind);
  }

  /** Supprime la pièce jointe confirmée, dans la base et dans le texte. */
  async function removeAttachment(): Promise<void> {
    const att = attachmentPendingDelete;
    attachmentPendingDelete = null;
    if (!att || !note) return;
    const id = note.id;

    attachmentError = '';
    attachBusy = true;
    try {
      await api.deleteAttachment(att.id);
      attachments = attachments.filter((a) => a.id !== att.id);
      editContent(id, (content) => stripAttachmentRefs(content, att.id));
    } catch (err) {
      attachmentError =
        err instanceof Error ? err.message : tr('The attachment could not be deleted.');
    } finally {
      attachBusy = false;
    }
  }

  function pickFolder(): void {
    if (!note) return;
    const id = note.id;
    folderPicker.set({
      title: tr('Move this note to…'),
      exclude: [],
      current: note.folderId,
      rootLabel: tr('No folder'),
      onpick: (folderId) => updateNote(id, { folderId })
    });
  }

  function addTag(tag: string) {
    if (note) updateSelected({ tags: [...(note.tags ?? []), tag] });
  }

  function removeTag(tag: string) {
    if (!note) return;
    updateSelected({ tags: (note.tags ?? []).filter((t) => t !== tag) });
  }
</script>

<section class="editor">
  {#if !note}
    {#if $page === 'trash'}
      <Trash />
    {:else if $page === 'files'}
      <Files />
    {:else if $page === 'tasks'}
      <Tasks />
    {:else if $page === 'review'}
      <Cards />
    {:else if $page === 'home'}
      <Home />
    {:else}
      <div class="nothing">
        <EmptyState
          icon="notes"
          title={tr('No note open')}
          message={$listCollapsed ? tr('Show the list to choose one.') : tr('Choose one from the list, or start writing.')}
          actionLabel={$listCollapsed ? tr('Show the list') : tr('New note')}
          onaction={() =>
            $listCollapsed ? listCollapsed.set(false) : void createNote($currentView.kind === 'folder' ? $currentView.folderId : null)}
        />
      </div>
    {/if}
  {:else}
    <div class="topbar">
      {#if $focusMode}
        <button class="btn sm" title={tr('Leave focus mode (Ctrl+\\)')} onclick={() => focusMode.set(false)}>
          <Icon name="panel-left" size={14} /> {tr('Leave focus mode')}
        </button>
      {:else if $listCollapsed}
        <button class="icon-btn" title={tr('Show the note list')} aria-label={tr('Show the note list')} onclick={() => listCollapsed.set(false)}>
          <Icon name="panel-left" />
        </button>
      {/if}
      <button class="place" title={tr('Move the note to another folder')} onclick={pickFolder}>
        <span class="square" data-cover={note.folderId ? $covers.get(note.folderId) : undefined}></span>
        <span>{note.folderId ? pathLabel(folderPath($folders, note.folderId)) : tr('Unsorted')}</span>
      </button>
      <div class="save" role="status" aria-live="polite">
        {#if $saveState === 'error'}
          <button class="retry" title={tr('Try again now')} onclick={() => void retrySave()}>
            <Icon name="alert" size={13} />
            {tr('{error} — try again', { error: SAVE_LABELS.error })}
          </button>
        {:else}
          {SAVE_LABELS[$saveState] ?? ''}
        {/if}
      </div>

      <div class="segmented modes" role="group" aria-label={tr('View mode')}>
        {#each MODES as m (m.value)}
          <button
            class:active={mode === m.value}
            aria-pressed={mode === m.value}
            aria-label={m.label}
            title={`${m.label} — ${m.hint}`}
            onclick={() => setMode(m.value)}
          >
            <Icon name={m.icon} size={15} />
            <span class="seg-label">{m.label}</span>
          </button>
        {/each}
      </div>
      {#if !$focusMode}
        <button class="icon-btn" title={tr('Focus mode (Ctrl+\\)')} aria-label={tr('Focus mode')} onclick={() => focusMode.set(true)}>
          <Icon name="focus" />
        </button>
      {/if}
      <button
        class="icon-btn"
        title={tr('Share this note offline (file or local network)')}
        aria-label={tr('Share the note')}
        onclick={() => shareDialog.set({ scope: 'note', id: note?.id ?? '' })}
      >
        <Icon name="share" />
      </button>
      <Menu label={tr('More actions on the note')} align="end">
        {#snippet trigger()}<Icon name="more" size={18} />{/snippet}
        <button role="menuitem" onclick={toggleSplit}><Icon name="columns" /> {$splitOpen ? tr('Close the side note') : tr('Open a note beside this one')}</button>
        <button role="menuitem" onclick={() => (linksOpen = true)}><Icon name="link" /> {tr('Links of this note')}</button>
        {#if cardInfo && cardInfo.total > 0}
          <button role="menuitem" onclick={() => void startReview({ noteId: note.id })}><Icon name="layers" /> {tr('Review this note')}</button>
        {/if}
        <button role="menuitem" onclick={() => (versionsOpen = true)}><Icon name="clock" /> {tr('Previous versions')}</button>
        <button role="menuitem" onclick={() => void exportSelectedNote()}><Icon name="download" /> {tr('Export as Markdown')}</button>
        <hr />
        <button role="menuitem" class="danger" onclick={() => (pendingDelete = true)}><Icon name="trash" /> {tr('Move to trash')}</button>
      </Menu>
    </div>

    {#if mode === 'edit' || mode === 'split'}
      <div class="formatbar" role="toolbar" aria-label={tr('Formatting')}>
        <button class="icon-btn" title={tr('Undo (Ctrl+Z)')} aria-label={tr('Cancel')} onclick={undo}><Icon name="undo" /></button>
        <button class="icon-btn" title={tr('Redo (Ctrl+Shift+Z)')} aria-label={tr('Redo')} onclick={redo}><Icon name="redo" /></button>
        <span class="sep" aria-hidden="true"></span>
        <Menu label={tr('Text style')} class="tool-btn style">
          {#snippet trigger()}{STYLES.find((s) => s.value === look.style)?.label} <Icon name="chevron-down" size={13} />{/snippet}
          {#each STYLES.filter((s) => s.menu) as s (s.value)}
            <button role="menuitem" class={s.class} onclick={() => editor?.setStyle(s.value)}>{s.label}</button>
          {/each}
          <hr />
          <button role="menuitem" onclick={() => editor?.clear()}><Icon name="eraser" /> {tr('Clear formatting')}</button>
        </Menu>
        <button class="icon-btn" aria-pressed={look.types.has('strong')} title={tr('Bold (Ctrl+B)')} aria-label={tr('Bold')} onclick={() => editor?.toggle('strong')}><Icon name="bold" /></button>
        <button class="icon-btn" aria-pressed={look.types.has('em')} title={tr('Italic (Ctrl+I)')} aria-label={tr('Italic')} onclick={() => editor?.toggle('em')}><Icon name="italic" /></button>
        <button class="icon-btn" aria-pressed={look.types.has('mark')} title={tr('Highlight')} aria-label={tr('Highlight')} onclick={() => editor?.toggle('mark')}><Icon name="highlight" /></button>
        <button class="icon-btn" aria-pressed={look.types.has('link') || look.types.has('wiki')} title={tr('Link (Ctrl+L)')} aria-label={tr('Link')} onclick={startLink}><Icon name="link" /></button>
        <span class="sep" aria-hidden="true"></span>
        <button class="icon-btn" aria-pressed={look.style === 'bullet'} title={tr('Bulleted list')} aria-label={tr('Bulleted list')} onclick={() => editor?.setStyle('bullet')}><Icon name="list" /></button>
        <button class="icon-btn" aria-pressed={look.style === 'number'} title={tr('Numbered list')} aria-label={tr('Numbered list')} onclick={() => editor?.setStyle('number')}><Icon name="list-ordered" /></button>
        <button class="icon-btn" aria-pressed={look.style === 'task'} title={tr('Checkbox')} aria-label={tr('Checkbox')} onclick={() => editor?.setStyle('task')}><Icon name="check-square" /></button>
        <span class="sep" aria-hidden="true"></span>
        <Menu label={tr('Insert')} class="tool-btn">
          {#snippet trigger()}{tr('Insert')} <Icon name="chevron-down" size={13} />{/snippet}
          <button role="menuitem" disabled={attachBusy} onclick={() => imageInput?.click()}><Icon name="image" /> {tr('Image from this computer')}</button>
          <button role="menuitem" disabled={attachBusy} onclick={() => anyInput?.click()}><Icon name="paperclip" /> {tr('Attachment')}</button>
          <button role="menuitem" onclick={() => editor?.insertTable()}><Icon name="layout" /> {tr('Table')}</button>
          <hr />
          <button role="menuitem" onclick={() => editor?.setStyle('quote')}><Icon name="quote" /> {tr('Quote')}</button>
          <button role="menuitem" onclick={() => editor?.toggle('code')}><Icon name="code" /> {tr('Inline code')}</button>
          <button role="menuitem" onclick={() => editor?.insertCode()}><Icon name="code-block" /> {tr('Code block')}</button>
          <button role="menuitem" onclick={() => editor?.insertBlock('---\n')}><Icon name="minus" /> {tr('Divider')}</button>
        </Menu>
        <button class="tool-btn" aria-pressed={look.types.has('cloze')} title={tr('Review card (Ctrl+J): hides the selected words, or adds a question')} aria-label={tr('Card')} onclick={addCard}>
          <Icon name="cloze" size={15} /> <span class="card-label">{tr('Card')}</span>
        </button>
      </div>
    {/if}

    <input
      bind:this={imageInput}
      type="file"
      accept="image/*"
      multiple
      class="file-input"
      tabindex="-1"
      aria-hidden="true"
      onchange={(e) => void onFilesPicked(e, 'image')}
    />
    <input
      bind:this={anyInput}
      type="file"
      multiple
      class="file-input"
      tabindex="-1"
      aria-hidden="true"
      onchange={(e) => void onFilesPicked(e, 'any')}
    />

    <div class="document" class:split={mode === 'split' || mode === 'mindmap'}>
      <div class="head">
        <!-- Le double invisible (data-value) donne au champ la hauteur d'un titre long. -->
        <div class="title" data-value={note.title}>
          <textarea
            bind:this={titleEl}
            rows="1"
            value={note.title}
            placeholder={tr('Note title')}
            aria-label={tr('Note title')}
            oninput={(e) => updateSelected({ title: e.currentTarget.value.replace(/\s*\n\s*/g, ' ') })}
            onkeydown={(e) => {
              if (e.key !== 'Enter' || e.isComposing) return;
              e.preventDefault();
              editor?.focus();
            }}
            onblur={() => void flushSave()}
          ></textarea>
        </div>

        <div class="meta-row">
          {#if proposal}
            <span class="proposal" role="status" title={[proposal.tags.length ? tr('Tags in common: {tags}', { tags: proposal.tags.join(', ') }) : '', proposal.terms.length ? tr('Words in common: {words}', { words: proposal.terms.join(', ') }) : ''].filter(Boolean).join(' — ')}>
              {tr('Move to')}
              <span class="square" data-cover={$covers.get(proposal.folderId)}></span>
              <strong>{pathLabel(proposal.path)}</strong>{tr('?')}
              <button class="btn sm" onclick={() => note && void acceptSuggestion(note.id, proposal.folderId)}>{tr('Move')}</button>
              <button class="icon-btn sm" title={tr('Dismiss')} aria-label={tr('Dismiss the suggestion')} onclick={() => note && (dismissed = new Set(dismissed).add(note.id))}><Icon name="x" size={13} /></button>
            </span>
          {/if}

          <div class="tags">
            {#each note.tags ?? [] as tag (tag)}
              <span class="tag">
                <button class="tag-text" title={tr('Show the notes tagged #{tag}', { tag })} onclick={() => openView({ kind: 'tag', tag })}>{tag}</button>
                <button class="tag-x" title={tr('Remove “{tag}”', { tag })} aria-label={tr('Remove the tag {tag}', { tag })} onclick={() => removeTag(tag)}>
                  <Icon name="x" size={10} stroke={2.4} />
                </button>
              </span>
            {/each}
            <!-- Un champ par note : un texte commencé ne passe pas à la suivante. -->
            {#key note.id}
              <TagInput all={$allTags} has={note.tags ?? []} onadd={addTag} />
            {/key}
          </div>
        </div>

        {#if attachments.length > 0 || attachmentError}
          <div class="attachments">
            <span class="attachments-label">
              <Icon name="paperclip" size={12} />
              {tr('Attachments')}
            </span>
            <div class="attachment-list">
              {#each attachments as att (att.id)}
                <span class="attachment" title={`${att.filename} — ${att.mime}`}>
                  <button class="attachment-open" title={tr('Read this file')} aria-label={tr('Read {name}', { name: att.filename })} onclick={() => void openAttachmentViewer(att.id)}>
                    <span class="attachment-name">{att.filename}</span>
                  </button>
                  <span class="attachment-size">{attachmentSize(att.size)}</span>
                  <button
                    class="attachment-x"
                    title={tr('Delete “{name}”', { name: att.filename })}
                    aria-label={tr('Delete the attachment {name}', { name: att.filename })}
                    disabled={attachBusy}
                    onclick={() => (attachmentPendingDelete = att)}
                  >
                    <Icon name="x" size={10} stroke={2.4} />
                  </button>
                </span>
              {/each}
            </div>
            {#if attachmentError}
              <span class="attachment-error" role="alert">{attachmentError}</span>
            {/if}
          </div>
        {/if}
      </div>

      <div class="panes">
        {#if editing}
          <div class="pane write" class:mapview={mode === 'mindmap'}>
            {#if mode === 'mindmap'}
              {#key note.id}
                <MindmapView content={note.content} title={note.title} />
              {/key}
            {:else}
              {#key `${note.id} ${mode} ${$display.latex} ${$display.spellcheck}`}
                <LiveEditor
                  bind:this={editor}
                  value={note.content}
                  source={mode === 'split'}
                  spellcheck={$display.spellcheck}
                  latex={$display.latex}
                  label={tr('Note content')}
                  placeholder={tr('Write here…')}
                  onchange={(value, typing) => applyContent(value, typing)}
                  onblur={() => void flushSave()}
                  onundo={undo}
                  onredo={redo}
                  onlook={(next) => (look = next)}
                  onspan={(span) => (span ? openPanel({ kind: 'span', span }) : panel?.panel.kind === 'span' && closePanel(false))}
                  oncard={addCard}
                  onlink={startLink}
                  onnote={(title) => void openTitle(title)}
                  onsuggest={(query) => findNotes(query, others).map((n) => ({ title: n.title, place: pathLabel(folderPath($folders, n.folderId)) }))}
                />
              {/key}
            {/if}
          </div>
        {/if}
        {#if mode === 'split' || mode === 'preview'}
          <div class="pane read">
            <div class="preview-holder">
              <MarkdownPreview content={note.content} onTaskToggle={toggleTask} onWikiLink={(title) => void openTitle(title)} />
            </div>
          </div>
        {/if}
      </div>
    </div>

    {#if incoming.length}
      <nav class="incoming" aria-label={tr('Notes that lead here')}>
        <span>{tr('Linked from')}</span>
        <div>
          {#each incoming.slice(0, 12) as n (n.id)}
            <button title={n.title} onclick={() => void selectNote(n.id)}>
              <span class="square" data-cover={n.folderId ? $covers.get(n.folderId) : undefined}></span>
              <span class="name">{n.title || tr('Untitled')}</span>
            </button>
          {/each}
        </div>
        {#if incoming.length > 2}
          <button onclick={() => (linksOpen = true)}>{tr('See all {n}', { n: incoming.length })}</button>
        {/if}
      </nav>
    {/if}

    <div class="statusbar">
      <div class="details">
        {#if attachNotice}
          <span class="attach-notice" role="alert">{attachNotice}</span>
        {/if}
        <span>{trn(wordCount, '{n} word', '{n} words')}</span>
        <span>{tr('{n} min read', { n: readingMinutes })}</span>
        {#if cardInfo && cardInfo.total > 0}
          <button class="cards-chip" title={tr('Review this note')} onclick={() => void startReview({ noteId: note.id })}>
            {#if recalls.length > 0}<span class="recalls" style:--w="{recalls.length * 11}px"><MemorySquares values={recalls} /></span>{:else}<Icon name="layers" size={12} />{/if}
            {trn(cardInfo.total, '{n} card', '{n} cards')}
            {#if cardInfo.due > 0}{tr('· {n} due', { n: cardInfo.due })}{/if}
          </button>
        {/if}
      </div>
      <span title={tr('Created on {date}', { date: formatFullDate(note.createdAt) })}>{tr('Edited {when}', { when: formatRelative(note.updatedAt) })}</span>
    </div>
  {/if}
</section>

{#if panel && editing}
  {#key panel}
    <CaretPanel
      panel={panel.panel}
      box={panel.box}
      notes={others}
      onclose={closePanel}
      oncard={(line) => editor?.insertBlock(line)}
      onlink={addLink}
      onedit={editSpan}
      onunwrap={(span) => {
        panel = null;
        editor?.unwrap(span);
      }}
      onopen={openSpan}
    />
  {/key}
{/if}

{#if pendingDelete && note}
  <ConfirmDialog
    title={tr('Move this note to the trash?')}
    message={tr('“{title}” will move to the trash: it leaves your lists and the search, but everything is kept and you can restore it from “Trash”.', { title: note.title || tr('Untitled') })}
    confirmLabel={tr('Move to trash')}
    onconfirm={() => void onDelete()}
    oncancel={() => (pendingDelete = false)}
  />
{/if}

{#if $missingNote}
  <Dialog title={tr('Create this note?')} onclose={() => missingNote.set(null)} width="27rem">
    <p class="missing">{tr('No note is called “{title}”.', { title: $missingNote })}</p>
    {#snippet footer()}
      <button class="btn" onclick={() => missingNote.set(null)}>{tr('Cancel')}</button>
      <button class="btn primary" data-autofocus onclick={() => void createMissing($missingNote)}>{tr('Create')}</button>
    {/snippet}
  </Dialog>
{/if}

{#if versionsOpen && note}
  <VersionHistory
    noteId={note.id}
    onclose={() => (versionsOpen = false)}
    onrestored={() => void reloadData().then(flushSave)}
  />
{/if}

{#if linksOpen && note}
  <NoteLinks {note} onclose={() => (linksOpen = false)} />
{/if}

{#if attachmentPendingDelete}
  <ConfirmDialog
    title={tr('Delete this attachment?')}
    message={tr('“{name}” will be removed from the note and its backups. The matching reference will be removed from the text too.', { name: attachmentPendingDelete.filename })}
    confirmLabel={tr('Delete')}
    onconfirm={() => void removeAttachment()}
    oncancel={() => (attachmentPendingDelete = null)}
  />
{/if}

<style>
  .editor {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--app-bg);
    container: editor / inline-size;
  }

  .nothing {
    flex: 1;
    display: grid;
    place-items: center;
  }

  /* --- barre supérieure ------------------------------------------------ */
  .topbar {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 48px;
    padding: 0 0.75rem 0 1rem;
  }
  .place {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 3.5rem;
    height: 30px;
    margin-left: -0.4rem;
    padding: 0 0.6rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--t-sm);
    font-weight: 550;
    cursor: pointer;
  }
  .place:hover {
    background: var(--hover);
  }
  .place span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .save {
    flex: 1;
    min-width: 0;
    padding-left: 0.3rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-faint);
    font-size: var(--t-sm);
  }
  .retry {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    height: 26px;
    padding: 0 0.6rem;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .modes {
    margin-right: 0.4rem;
  }
  .modes button {
    padding: 0 0.6rem;
  }
  /* Ni la graisse ni le libellé ne changent : les boutons restent sous la souris. */
  .modes button.active {
    font-weight: inherit;
  }

  /* --- barre de mise en forme ------------------------------------------ */
  .formatbar {
    display: flex;
    align-items: center;
    gap: 1px;
    padding: 0 1rem 0.35rem 0.65rem;
    border-bottom: 1px solid var(--border);
    /* Un bouton qui ne tient pas passe à la ligne : coupé, il ne se voyait plus. */
    flex-wrap: wrap;
  }
  .formatbar :global(.tool-btn) {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    height: 30px;
    padding: 0 0.5rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: var(--t-sm);
    font-weight: 550;
    white-space: nowrap;
    cursor: pointer;
  }
  .formatbar :global(.tool-btn:hover),
  .formatbar :global(.tool-btn[aria-expanded='true']) {
    background: var(--hover);
    color: var(--text);
  }
  .formatbar :global(.tool-btn.style) {
    justify-content: space-between;
    min-width: 6.5rem;
  }
  .formatbar .tool-btn[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent-text);
  }
  .h1,
  .h2,
  .h3 {
    font-family: var(--font-heading) !important;
    font-weight: 700 !important;
  }
  .h1 {
    font-size: 1.2rem !important;
  }
  .h2 {
    font-size: 1.05rem !important;
  }
  .h3 {
    font-size: 0.95rem !important;
  }
  .sep {
    flex-shrink: 0;
    width: 1px;
    height: 16px;
    margin: 0 0.35rem;
    background: var(--border);
  }

  /* Les entrées de fichier sont déclenchées par les boutons de la barre. */
  .file-input {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0 0 0 0);
    border: 0;
  }

  /* --- document -------------------------------------------------------- */
  .document {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0 1rem;
  }
  .head {
    width: 100%;
    max-width: var(--editor-width);
    padding: 1.75rem 0.9rem 0;
  }
  .document.split .head {
    max-width: calc(var(--editor-width) * 2 + 2rem);
  }

  .title {
    display: grid;
    color: var(--text);
    font-family: var(--font-heading);
    font-size: var(--title-size);
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.2;
  }
  .title::after,
  .title textarea {
    grid-area: 1 / 1;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: none;
    font: inherit;
    letter-spacing: inherit;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .title::after {
    content: attr(data-value) ' ';
    visibility: hidden;
  }
  .title textarea {
    outline: none;
    overflow: hidden;
    resize: none;
    background: transparent;
    color: inherit;
  }
  .title textarea::placeholder {
    color: var(--text-faint);
    font-weight: 600;
  }

  .meta-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    min-height: 28px;
    margin-top: 0.5rem;
    font-size: var(--t-sm);
  }
  .proposal {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--text-soft);
  }
  .proposal strong {
    color: var(--text);
  }
  .tags {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.15rem 0.6rem;
  }
  .tag {
    display: inline-flex;
    align-items: center;
  }
  .tag .tag-text {
    padding: 0;
    border: none;
    background: none;
    color: var(--text-soft);
    font: inherit;
    cursor: pointer;
  }
  .tag .tag-text:hover {
    color: var(--text);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .tag-x {
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--text-faint);
    cursor: pointer;
  }
  .tag-x:hover {
    background: var(--hover);
    color: var(--text);
  }

  .attachments {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem 0.6rem;
    margin-top: 0.6rem;
  }
  .attachments-label {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--text-faint);
    font-size: 0.74rem;
  }
  .attachment-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .attachment {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    max-width: 16rem;
    padding: 0.15rem 0.3rem 0.15rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
    font-size: 0.76rem;
  }
  .attachment-open {
    min-width: 0;
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .attachment-open:hover {
    color: var(--accent-text);
    text-decoration: underline;
  }
  .attachment-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .attachment-size {
    color: var(--text-faint);
  }
  .attachment-x {
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--text-soft);
    cursor: pointer;
  }
  .attachment-x:hover {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .attachment-error,
  .attach-notice {
    color: var(--danger);
    font-size: 0.78rem;
  }

  /* --- panneaux d'écriture et d'aperçu ---------------------------------- */
  .panes {
    flex: 1;
    min-height: 0;
    width: 100%;
    display: flex;
    justify-content: center;
    gap: 2rem;
  }
  .pane {
    flex: 1;
    min-width: 0;
    max-width: var(--editor-width);
    min-height: 0;
    overflow-y: auto;
  }
  .document.split .pane {
    max-width: none;
  }
  /* Une seule colonne : le volet prend toute la largeur, pour que sa barre de
     défilement soit au bord ; le texte reste sous le titre. */
  .document:not(.split) .panes {
    --beside: max(1rem, (100cqw - var(--editor-width)) / 2);
    width: 100cqw;
  }
  .document:not(.split) .pane {
    max-width: none;
  }
  .document:not(.split) .preview-holder {
    padding-inline: calc(var(--beside) + 0.9rem);
  }
  .document.split .read {
    border-left: 1px solid var(--border);
    padding-left: 2rem;
  }

  /* Mode carte mentale : le canevas SVG occupe tout le volet. */
  .pane.write.mapview {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .preview-holder {
    padding: 1rem 0.9rem 3rem;
  }

  /* --- barre d'état ----------------------------------------------------- */
  .statusbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 30px;
    padding: 0 1rem;
    color: var(--text-faint);
    font-size: var(--t-xs);
    white-space: nowrap;
  }
  .details {
    display: flex;
    align-items: center;
    gap: 1rem;
  }
  .cards-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.15rem 0.45rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--accent-text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  /* Seize carrés au plus, sur une ligne : la grille s'ajuste à la largeur. */
  .recalls {
    display: grid;
    width: var(--w);
    height: 11px;
  }
  /* Une seule ligne : un nom qui n'y tient pas entier passe à la suivante, cachée. */
  .incoming {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.35rem 1rem;
    border-top: 1px solid var(--border);
    color: var(--text-faint);
    font-size: var(--t-sm);
  }
  .incoming > span,
  .incoming > button {
    flex: none;
  }
  .incoming > div {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    min-width: 0;
    height: 28px;
    overflow: hidden;
  }
  .incoming button {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    max-width: 100%;
    height: 28px;
    padding: 0 0.5rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .incoming button:hover {
    background: var(--hover);
  }
  .incoming .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .missing {
    margin: 0;
    color: var(--text-soft);
  }
  .cards-chip:hover {
    background: var(--accent-soft);
  }

  /* La place manque : les modes gardent leur icône et leur infobulle. */
  @container editor (max-width: 46rem) {
    .seg-label {
      display: none;
    }
  }
  @container editor (max-width: 38rem) {
    .save:not(:has(.retry)) {
      display: none;
    }
    .modes {
      margin-left: auto;
    }
    .card-label {
      display: none;
    }
  }
  @container editor (max-width: 35rem) {
    .sep {
      margin: 0 0.1rem;
    }
  }
</style>
