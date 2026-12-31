/**
 * Store principal de l'espace de travail : notes, dossiers, vues,
 * recherche, état de sauvegarde et autosauvegarde débordée.
 * Toutes les écritures passent par la couche `api/` (contrat unique),
 * jamais directement depuis les composants (ARCHITECTURE.md §2).
 */

import { derived, get, writable } from 'svelte/store';
import { api } from '../api/client';
import { refreshReview, scheduleReviewRefresh } from './review';
import { modeForNote, page, type Page } from './ui';
import { SaveQueue } from './saveQueue';
import { ancestorIds, buildTree, subtreeIds } from '../utils/folders';
import { coverMap } from '../utils/covers';
import { countTags, sameTag } from '../tags';
import { backlinksFor, linkName, renameLinks, resolveNoteByTitle } from '../wiki';
import type {
  Folder,
  FolderSpec,
  FolderSuggestion,
  InboxItem,
  Note,
  NotePatch,
  RestorePreview,
  SaveState,
  TreeResult,
  SearchHit,
  View
} from '../api/types';
import { locale, tr, trn } from '../i18n.ts';
import { readPdfs } from './pdfs';

/** Délai sans saisie avant écriture (cahier des charges §3.5 : courte période). */
const AUTOSAVE_DELAY_MS = 800;
/** Une saisie sans pause est tout de même écrite à cet intervalle. */
const AUTOSAVE_MAX_WAIT_MS = 3000;

// ---------------------------------------------------------------------------
// État brut
// ---------------------------------------------------------------------------

export const notes = writable<Note[]>([]);
export const folders = writable<Folder[]>([]);
export const loaded = writable<boolean>(false);

/** Corbeille : notes mises de côté, jamais détruites sans action explicite. */
export const trashedNotes = writable<Note[]>([]);

export const selectedNoteId = writable<string | null>(null);
/** Volet secondaire (split-screen) : la note affichée en lecture seule. */
export const splitNoteId = writable<string | null>(null);
export const splitOpen = derived(splitNoteId, ($id) => $id !== null);
export const currentView = writable<View>({ kind: 'all' });
export const searchQuery = writable<string>('');
export const saveState = writable<SaveState>('saved');

// ---------------------------------------------------------------------------
// État dérivé
// ---------------------------------------------------------------------------

export const selectedNote = derived([notes, selectedNoteId], ([$notes, $id]) =>
  $id ? ($notes.find((n) => n.id === $id) ?? null) : null
);

export const splitNote = derived([notes, splitNoteId], ([$notes, $id]) =>
  $id ? ($notes.find((n) => n.id === $id) ?? null) : null
);

/** Étiquettes en usage, de A à Z, avec le nombre de notes de chacune. */
export const allTags = derived(notes, ($notes) =>
  countTags($notes).sort((a, b) => a.tag.localeCompare(b.tag, locale))
);

/**
 * Résultats du moteur de recherche du backend (SQLite FTS5 — ADR-003).
 * La recherche n'est pas locale au frontend : le Set contient les ids
 * de notes qui matchent, ou null quand la recherche est vide.
 */
/** Extraits de recherche (ADR-003) indexés par identifiant de note.
 * `null` tant qu'aucune réponse n'est arrivée : on ne présente alors ni
 * faux « aucun résultat », ni extraits périmés. */
export const remoteSearchHits = writable<Map<string, SearchHit> | null>(null);

let searchSeq = 0;
let searchTimer: ReturnType<typeof setTimeout> | null = null;
let workspaceListenersReady = false;
/** Dernier texte de recherche dont les extraits ont été écartés. */
let lastSearchedQuery: string | null = null;

function handleBeforeUnload(e: BeforeUnloadEvent): void {
  if (!saveQueue.hasPending) return;
  void saveQueue.flush();
  // L'écriture passe par le pont Wails et ne peut pas être attendue :
  // on demande confirmation plutôt que de perdre la saisie en silence.
  e.preventDefault();
  e.returnValue = tr('Some changes are not saved yet.');
}

/** Filet de sécurité : exécuté même si `beforeunload` est ignoré. */
function handlePageHide(): void {
  if (saveQueue.hasPending) void saveQueue.flush();
}

/** Fenêtre masquée (fenêtre réduite, session verrouillée) : on écrit tout
 *  de suite plutôt que d'attendre le délai d'autosauvegarde. */
function handleVisibilityChange(): void {
  if (document.visibilityState === 'hidden' && saveQueue.hasPending) void saveQueue.flush();
}

/** Relance de la recherche backend, défendue contre les réponses en retard. */
export function scheduleSearch(delayMs = 200): void {
  // Dès que le texte change, les extraits connus ne décrivent plus la
  // requête courante : on les écarte tout de suite plutôt que de laisser
  // la liste filtrée par les résultats précédents (§3.3).
  const current = get(searchQuery).trim();
  if (current !== lastSearchedQuery) {
    lastSearchedQuery = current;
    remoteSearchHits.set(null);
  }

  if (searchTimer !== null) clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = get(searchQuery).trim();
    if (!q) {
      remoteSearchHits.set(null);
      return;
    }
    const seq = ++searchSeq;
    try {
      const hits: SearchHit[] = await api.searchNotes(q);
      if (seq !== searchSeq) return; // réponse obsolète : on ignore
      // La liste a une ligne par note. L'extrait de la note passe avant celui de son
      // fichier, qui le suit : à l'envers, le premier reçu est écrit en dernier.
      remoteSearchHits.set(new Map(hits.reverse().map((h) => [h.noteId, h])));
    } catch {
      if (seq === searchSeq) remoteSearchHits.set(null);
    }
  }, delayMs);
}

/** Liste des notes de la vue courante, filtrée par la recherche backend. */
export const filteredNotes = derived(
  [notes, currentView, searchQuery, remoteSearchHits, folders],
  ([$notes, $view, $query, $hits, $folders]) => {
    let list = $notes;

    switch ($view.kind) {
      case 'all':
        list = list.filter(() => true);
        break;
      case 'favorites':
        list = list.filter((n) => n.isPinned);
        break;
      case 'folder': {
        // Un dossier montre ses notes ET celles de ses sous-dossiers.
        const ids = subtreeIds($folders, $view.folderId);
        list = list.filter((n) => n.folderId !== null && ids.has(n.folderId));
        break;
      }
      case 'inbox':
        list = list.filter((n) => !n.folderId);
        break;
      case 'tag':
        list = list.filter((n) => (n.tags ?? []).some((t) => sameTag(t, $view.tag)));
        break;
    }

    // La recherche s'appuie sur les extraits du moteur du backend
    // (SQLite FTS5, §3.3). Les extraits sont invalidés dès que la requête
    // change : la liste n'est jamais filtrée par une requête précédente.
    // En leur absence, un filtre local provisoire prend le relais, et
    // `searchPending` évite d'annoncer un « aucun résultat » prématuré.
    const q = $query.trim();
    if (q) {
      if ($hits) {
        list = list.filter((n) => $hits.has(n.id));
      } else {
        // Réponse du moteur encore attendue : filtre local provisoire,
        // remplacé dès l'arrivée des extraits de FTS5. `searchPending`
        // empêche la liste d'annoncer « aucun résultat » trop tôt.
        list = list.filter(
          (n) =>
            n.title.toLowerCase().includes(q.toLowerCase()) ||
            n.content.toLowerCase().includes(q.toLowerCase()) ||
            (n.tags ?? []).some((t) => t.toLowerCase().includes(q.toLowerCase()))
        );
      }
    }

    // Favoris d'abord, puis modification la plus récente.
    return [...list].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      // Dates ISO : l'ordre des caractères suffit, et ne coûte rien sur des milliers de notes.
      return a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
    });
  }
);

/** Arbre des dossiers, avec le nombre de notes de chacun (sous-dossiers compris). */
/** Couleur de chaque dossier, héritage compris. */
export const covers = derived(folders, coverMap);

export const folderTree = derived([folders, notes], ([$folders, $notes]) => buildTree($folders, $notes));

/** Notes sans dossier : la boîte « À classer ». */
export const inboxCount = derived(notes, ($notes) => $notes.filter((n) => !n.folderId).length);

/** Notes cochées dans la liste (Ctrl/Maj+clic) pour un rangement groupé. */
export const selectedIds = writable<Set<string>>(new Set());

export function clearSelection(): void {
  selectedIds.set(new Set());
}

/** Y a-t-il au moins une note dans l'application ? (état vide du CDC §4.3) */
export const hasAnyNote = derived(notes, ($notes) => $notes.length > 0);

/**
 * Une recherche est en cours d'exécution côté backend. Pendant ce délai
 * la liste ne doit annoncer ni « aucun résultat », ni des extraits
 * d'une requête précédente : elle attend (§3.3).
 */
export const searchPending = derived(
  [searchQuery, remoteSearchHits],
  ([$searchQuery, $hits]) => $searchQuery.trim().length > 0 && $hits === null
);

/** Nombre de favoris, pour le compteur de la barre latérale. */
export const favoritesCount = derived(notes, ($notes) => $notes.filter((n) => n.isPinned).length);

// ---------------------------------------------------------------------------
// Autosauvegarde
// ---------------------------------------------------------------------------

const saveQueue = new SaveQueue<NotePatch, Note>({
  delayMs: AUTOSAVE_DELAY_MS,
  maxWaitMs: AUTOSAVE_MAX_WAIT_MS,
  write: (id, patch) => api.updateNote(id, patch),
  onState: (state) => saveState.set(state),
  onSaved: (id, updated, superseded) => {
    notes.update((list) =>
      list.map((n) => {
        if (n.id !== id) return n;
        // Une saisie plus récente est en attente : ne pas écraser
        // les champs modifiés localement depuis cette écriture.
        if (superseded) return { ...n, updatedAt: updated.updatedAt };
        // Le backend retire les espaces au bord du titre. Le champ les garde :
        // sinon « Réunion » + pause + « budget » donne « Réunionbudget ».
        const title = n.title.trim() === updated.title ? n.title : updated.title;
        return { ...updated, title, tags: [...(updated.tags ?? [])] };
      })
    );
    // Le contenu vient de changer : l'index de recherche backend est
    // lui aussi potentiellement périmé — on relance si une requête
    // est active (CDC §3.3 : résultats toujours justes).
    if (get(searchQuery).trim()) scheduleSearch(50);
    // Les cartes de révision suivent le texte de la note (ADR-007).
    scheduleReviewRefresh();
    // Calcul coûteux : plus long que l'écart entre deux écritures, il attend
    // que la saisie s'arrête.
    scheduleInboxRefresh(AUTOSAVE_MAX_WAIT_MS + 1000);
  }
});

/** Annonce « Enregistré », sauf si une autre note attend encore d'être écrite. */
function markSavedIfIdle(): void {
  if (!saveQueue.hasPending) saveState.set('saved');
}

/** Force l'écriture immédiate. `false` : des modifications restent non écrites. */
export function flushSave(): Promise<boolean> {
  followRename();
  return saveQueue.flush();
}

/** Titre en cours de changement : l'ancien, et les notes qui y mènent. */
let renaming: { id: string; from: string; linked: string[] } | null = null;

/** À appeler avant de changer un titre : `flushSave` corrigera les liens. */
export function trackTitle(id: string): void {
  if (renaming?.id === id) return;
  followRename();
  const note = get(notes).find((n) => n.id === id);
  // La note elle-même en est : elle peut se citer.
  if (note) renaming = { id, from: note.title, linked: [id, ...backlinksFor(note, get(notes)).map((n) => n.id)] };
}

/**
 * Le nouveau titre est fini : les liens le suivent. Pas à chaque lettre :
 * « Algo » deviendrait un instant le titre d'une autre note, et prendrait ses liens.
 */
function followRename(): void {
  if (!renaming) return;
  const { id, from, linked } = renaming;
  const title = get(notes).find((n) => n.id === id)?.title ?? '';
  // Titre effacé, pas encore remplacé : les liens attendent la suite.
  if (!linkName(title) && get(selectedNoteId) === id) return;
  renaming = null;
  let changed = 0;
  for (const n of get(notes).filter((n) => linked.includes(n.id))) {
    const content = renameLinks(n.content, from, title);
    if (content === n.content) continue;
    notes.update((list) => list.map((x) => (x.id === n.id ? { ...x, content } : x)));
    saveQueue.schedule(n.id, { content, keepDate: n.id !== id });
    changed++;
  }
  if (changed) announce(trn(changed, 'Links updated in {n} note.', 'Links updated in {n} notes.'));
}

// ---------------------------------------------------------------------------
// Actions utilisateur
// ---------------------------------------------------------------------------

export async function initWorkspace(): Promise<void> {
  const [loadedNotes, loadedFolders, safetyCopy] = await Promise.all([
    api.listNotes(),
    api.listFolders(),
    // Une migration de schéma a pu conserver la base précédente : elle
    // est annoncée, jamais laissée sur le disque sans le dire (§11).
    api.startupReport()
  ]);
  notes.set(loadedNotes ?? []);
  folders.set(loadedFolders ?? []);
  loaded.set(true);
  void refreshReview();
  void refreshInbox();
  void refreshTrash();
  readPdfs();

  if (safetyCopy) {
    notifyTransfer(
      'info',
      tr('Update applied. Your previous data is kept in {path}.', { path: safetyCopy })
    );
  }

  if (workspaceListenersReady) return;
  workspaceListenersReady = true;

  // Ces abonnements sont installés une seule fois, même après une nouvelle tentative.
  searchQuery.subscribe(() => scheduleSearch());
  window.addEventListener('beforeunload', handleBeforeUnload);
  window.addEventListener('pagehide', handlePageHide);
  document.addEventListener('visibilitychange', handleVisibilityChange);
}

/** Relit notes et dossiers (après un import, par exemple), sans toucher à la sélection. */
export async function reloadData(): Promise<void> {
  const [loadedNotes, loadedFolders] = await Promise.all([api.listNotes(), api.listFolders()]);
  // La base ne connaît pas encore les modifications en file : elles restent
  // affichées par-dessus ce qui vient d'être relu.
  notes.set((loadedNotes ?? []).map((n) => ({ ...n, ...saveQueue.pendingFor(n.id) })));
  folders.set(loadedFolders ?? []);
  void refreshReview();
  void refreshInbox();
  void refreshTrash();
  readPdfs();
}

/** Relit la corbeille seule (après une mise de côté ou une restauration). */
export async function refreshTrash(): Promise<void> {
  try {
    trashedNotes.set((await api.listTrashedNotes()) ?? []);
  } catch {
    // La corbeille est un confort, pas une donnée critique : un échec de
    // lecture ne doit pas masquer le reste de l'espace de travail.
    trashedNotes.set([]);
  }
}

/** Ouvre une page à la place de l'éditeur, modifications d'abord écrites. */
export async function goTo(next: Exclude<Page, 'notes'>): Promise<void> {
  await flushSave();
  selectedNoteId.set(null);
  page.set(next);
  if (next === 'trash') void refreshTrash();
}

/**
 * Montre une liste (dossier, étiquette, filtre) ; la note ouverte le reste. Le
 * texte cherché dans la liste d'avant s'efface : il viderait la nouvelle.
 */
export function openView(view: View): void {
  page.set('notes');
  searchQuery.set('');
  currentView.set(view);
}

/** Sélectionne une note en forçant d'abord l'écriture des modifications en attente. */
export async function selectNote(id: string): Promise<void> {
  if (id === get(selectedNoteId)) return;
  await flushSave();
  page.set('notes');
  modeForNote(false);
  selectedNoteId.set(id);
}

/** Lien vers une note qui n'existe pas : l'interface propose de la créer. */
export const missingNote = writable<string | null>(null);

/** Suit un lien, par le titre qu'il porte. */
export async function openTitle(title: string): Promise<void> {
  const target = resolveNoteByTitle(title, get(notes));
  if (target) await selectNote(target.id);
  else missingNote.set(title);
}

/** Renvoie la note créée, ou `null` si la création a échoué. */
export async function createNote(folderId: string | null = null, title = ''): Promise<Note | null> {
  await flushSave();
  try {
    const note = await api.createNote({ folderId, title });
    adoptNewNote(note);
    return note;
  } catch {
    saveState.set('error');
    return null;
  }
}

/** Une note fraîche prend la main : liste, vue, sélection, état de sauvegarde. */
function adoptNewNote(note: Note): void {
  notes.update((list) => [...list, note]);
  // Créée depuis un dossier, la note y reste visible.
  const view = get(currentView);
  if (view.kind !== 'folder' || view.folderId !== note.folderId) currentView.set({ kind: 'all' });
  searchQuery.set('');
  page.set('notes');
  modeForNote(true);
  selectedNoteId.set(note.id);
  markSavedIfIdle();
}

const longDate = (place: string): string =>
  new Date().toLocaleDateString(place, { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * « Note du jour » : la note titrée du jour (ex. « 11 novembre 2026 »).
 * Si elle existe déjà, on l'ouvre simplement — la capture du jour reste
 * un seul et même endroit, jamais une ribambelle de doublons.
 */
export async function createDailyNote(): Promise<void> {
  const title = longDate(locale);
  // A note made before the interface changed language is still today's note.
  const titles = [title, longDate('en-US'), longDate('en-GB'), longDate('fr-FR')];
  const existing = get(notes).find((n) => titles.includes(n.title));
  if (existing) {
    await selectNote(existing.id);
    announce(tr('“{title}” is already there.', { title }));
    return;
  }
  await flushSave();
  try {
    const note = await api.createNote({ title });
    adoptNewNote(note);
    announce(tr('“{title}” created.', { title }));
  } catch {
    saveState.set('error');
  }
}

/**
 * Séquence la mise à jour de la note sélectionnée : mémoires locales
 * immédiates, écriture débordée ensuite (cahier des charges §3.5).
 */
export function updateSelected(patch: NotePatch): void {
  const id = get(selectedNoteId);
  if (id) updateNote(id, patch);
}

/**
 * Même chose pour une note désignée : à employer après une attente, quand
 * l'utilisateur a pu ouvrir une autre note entre-temps.
 */
export function updateNote(id: string, patch: NotePatch): void {
  if (!get(notes).some((n) => n.id === id)) return;
  if (patch.title !== undefined) trackTitle(id);
  notes.update((list) => list.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  // Seuls les champs modifiés : renvoyer aussi le dossier ferait échouer sans
  // fin une écriture en attente, si ce dossier est supprimé entre-temps.
  // Une vraie modification date la note, même si un lien corrigé attendait.
  saveQueue.schedule(id, { ...patch, keepDate: undefined });
}

export async function togglePin(id: string): Promise<void> {
  await flushSave();
  let next: Note | null = null;
  notes.update((list) =>
    list.map((n) => {
      if (n.id !== id) return n;
      next = { ...n, isPinned: !n.isPinned };
      return next;
    })
  );
  const note = next as Note | null;
  if (note) saveQueue.schedule(id, { isPinned: note.isPinned });
}

export async function deleteNote(id: string): Promise<void> {
  await flushSave();
  try {
    await api.deleteNote(id);
    notes.update((list) => list.filter((n) => n.id !== id));
    if (get(selectedNoteId) === id) selectedNoteId.set(null);
    if (get(splitNoteId) === id) splitNoteId.set(null);
    markSavedIfIdle();
    void refreshTrash();
    void refreshReview();
    announce(tr('Note moved to the trash — you can restore it from “Trash”.'));
  } catch {
    saveState.set('error');
  }
}

// --- corbeille --------------------------------------------------------------

/** Sort une note de la corbeille et la rouvre dans l'espace de travail. */
export async function restoreTrashedNote(id: string): Promise<void> {
  try {
    const restored = await api.restoreNote(id);
    trashedNotes.update((list) => list.filter((n) => n.id !== id));
    notes.update((list) => [...list, restored]);
    void refreshReview();
    void refreshInbox();
    announce(tr('“{title}” restored.', { title: restored.title || tr('Untitled') }));
  } catch {
    announce(tr('The note could not be restored.'));
  }
}

/** Détruit définitivement une note de la corbeille (confirmation exigée par l'appelant). */
export async function deleteTrashedForever(id: string): Promise<boolean> {
  try {
    await api.deleteNoteForever(id);
    // La note n'existe plus : une écriture en échec ne réussirait jamais.
    saveQueue.discard(id);
    trashedNotes.update((list) => list.filter((n) => n.id !== id));
    void refreshReview();
    return true;
  } catch {
    announce(tr('The note could not be deleted forever.'));
    return false;
  }
}

/** Vide toute la corbeille (confirmation exigée par l'appelant). */
export async function emptyTrashAll(): Promise<void> {
  try {
    const n = await api.emptyTrash();
    for (const note of get(trashedNotes)) saveQueue.discard(note.id);
    trashedNotes.set([]);
    void refreshReview();
    announce(n === 0 ? tr('The trash was already empty.') : trn(n, '{n} note deleted forever.', '{n} notes deleted forever.'));
  } catch {
    announce(tr('The trash could not be emptied.'));
  }
}

/**
 * Dernière erreur d'une opération sur un dossier (création, renommage,
 * suppression). Affichée près de la liste des dossiers : elle reste
 * distincte de l'état d'enregistrement de la note ouverte, qui porte sur
 * un autre objet.
 */
export const folderError = writable<string | null>(null);

function folderErrorText(err: unknown): string {
  return err instanceof Error ? err.message : tr('The operation failed.');
}

export async function createFolder(name: string, parentId: string | null = null): Promise<boolean> {
  const trimmed = name.trim();
  if (!trimmed) return false;
  folderError.set(null);
  try {
    const folder = await api.createFolder(trimmed, parentId);
    folders.update((list) => [...list, folder]);
    return true;
  } catch (err) {
    // Une opération sur un dossier n'est pas un enregistrement de note :
    // l'erreur s'affiche près de la liste des dossiers, pas dans la barre
    // d'enregistrement de l'éditeur.
    folderError.set(folderErrorText(err));
    return false;
  }
}

export async function renameFolder(id: string, name: string): Promise<boolean> {
  const trimmed = name.trim();
  if (!trimmed) return false;
  folderError.set(null);
  try {
    const folder = await api.renameFolder(id, trimmed);
    // Le renommage ne dit rien du parent : on le conserve.
    folders.update((list) => list.map((f) => (f.id === id ? { ...f, name: folder.name } : f)));
    return true;
  } catch (err) {
    folderError.set(folderErrorText(err));
    return false;
  }
}

/** Change la couleur d'un dossier ('' = celle du dossier parent). */
export async function setFolderColor(id: string, color: string): Promise<void> {
  folderError.set(null);
  try {
    await api.setFolderColor(id, color);
    folders.update((list) => list.map((f) => (f.id === id ? { ...f, color } : f)));
  } catch (err) {
    folderError.set(folderErrorText(err));
  }
}

/** Supprime un dossier sans rien perdre : notes et sous-dossiers montent d'un niveau. */
export async function deleteFolder(id: string): Promise<boolean> {
  // Un rangement dans ce dossier peut encore attendre d'être écrit.
  await flushSave();
  folderError.set(null);
  try {
    const parent = get(folders).find((f) => f.id === id)?.parentId ?? null;
    const moved = await api.deleteFolder(id);
    folders.update((list) =>
      list.filter((f) => f.id !== id).map((f) => (f.parentId === id ? { ...f, parentId: parent } : f))
    );
    const where = new Map(moved.map((n) => [n.id, n.folderId ?? null]));
    notes.update((list) => list.map((n) => (where.has(n.id) ? { ...n, folderId: where.get(n.id) ?? null } : n)));
    // Si la vue courante est le dossier supprimé, on remonte chez son parent.
    const view = get(currentView);
    if (view.kind === 'folder' && view.folderId === id) {
      currentView.set(parent ? { kind: 'folder', folderId: parent } : { kind: 'all' });
    }
    return true;
  } catch (err) {
    folderError.set(folderErrorText(err));
    return false;
  }
}

/** Renomme une étiquette partout ; un nom déjà pris fusionne les deux. */
export function renameTag(from: string, to: string): Promise<boolean> {
  return changeTag(from, to);
}

/** Retire une étiquette de toutes les notes, qui restent. */
export function deleteTag(tag: string): Promise<boolean> {
  return changeTag(tag, null);
}

async function changeTag(from: string, to: string | null): Promise<boolean> {
  try {
    // Une modification pas encore écrite ramènerait l'ancienne étiquette.
    if (!(await flushSave())) throw new Error(tr('Some changes are not saved yet.'));
    await (to === null ? api.deleteTag(from) : api.renameTag(from, to));
    await reloadData();
  } catch (err) {
    notifyTransfer('error', folderErrorText(err));
    return false;
  }
  const view = get(currentView);
  if (view.kind === 'tag' && sameTag(view.tag, from)) currentView.set(to === null ? { kind: 'all' } : { kind: 'tag', tag: to });
  return true;
}

/** Annonce discrète en bas de la fenêtre (résultat d'une action de l'utilisateur). */
export function announce(text: string): void {
  notifyTransfer('info', text);
}

/**
 * Applique un modèle de dossiers : crée la structure (tout ou rien), la déplie et
 * ouvre son premier dossier. Les dossiers déjà présents au même endroit sont
 * réutilisés. Lève l'erreur du backend pour que la boîte la montre.
 */
export async function applyFolderTemplate(parentId: string | null, tree: FolderSpec[]): Promise<TreeResult> {
  const res = await api.createFolderTree(parentId, tree);
  const fresh = await api.listFolders();
  folders.set(fresh ?? []);
  if (parentId) expandFolder(parentId);
  for (const f of res.created) expandFolder(f.id);
  for (const id of res.rootIds) expandFolder(id);
  if (res.rootIds[0]) openView({ kind: 'folder', folderId: res.rootIds[0] });
  const n = res.created.length;
  announce(
    n === 0
      ? tr('This structure already exists: nothing to create.')
      : trn(n, '{n} folder created', '{n} folders created') + (res.existing > 0 ? tr(', {n} already there', { n: res.existing }) : '') + '.'
  );
  return res;
}

/** Déplace un dossier (et tout son contenu) sous un autre ; null = racine. */
export async function moveFolder(id: string, parentId: string | null): Promise<boolean> {
  folderError.set(null);
  try {
    await api.moveFolder(id, parentId);
    folders.update((list) => list.map((f) => (f.id === id ? { ...f, parentId } : f)));
    if (parentId) expandFolder(parentId);
    return true;
  } catch (err) {
    folderError.set(folderErrorText(err));
    return false;
  }
}

/** Range des notes dans un dossier (null = sans dossier), tout ou rien. */
export async function moveNotesTo(noteIds: string[], folderId: string | null): Promise<boolean> {
  if (noteIds.length === 0) return false;
  await flushSave();
  folderError.set(null);
  try {
    await api.moveNotes(noteIds, folderId);
    const ids = new Set(noteIds);
    notes.update((list) => list.map((n) => (ids.has(n.id) ? { ...n, folderId } : n)));
    clearSelection();
    if (folderId) expandFolder(folderId);
    void refreshInbox();
    return true;
  } catch (err) {
    folderError.set(folderErrorText(err));
    return false;
  }
}

// ---------------------------------------------------------------------------
// Arborescence dépliée (mémorisée localement : c'est de la présentation)
// ---------------------------------------------------------------------------

const EXPANDED_KEY = 'notecore.expandedFolders';

function readExpanded(): Set<string> {
  try {
    const raw = localStorage.getItem(EXPANDED_KEY);
    if (raw) return new Set(JSON.parse(raw) as string[]);
  } catch {
    /* stockage indisponible : tout replié */
  }
  return new Set();
}

export const expandedFolders = writable<Set<string>>(readExpanded());
expandedFolders.subscribe((set) => {
  try {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify([...set]));
  } catch {
    /* sans conséquence */
  }
});

export function toggleFolder(id: string): void {
  expandedFolders.update((set) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  });
}

/** Déplie un dossier et tous ses ancêtres (après un rangement, une création…). */
export function expandFolder(id: string): void {
  expandedFolders.update((set) => {
    const next = new Set(set);
    next.add(id);
    for (const a of ancestorIds(get(folders), id)) next.add(a);
    return next;
  });
}

// ---------------------------------------------------------------------------
// Rangement intelligent : propositions de dossier (ADR-009)
// ---------------------------------------------------------------------------

/** Propositions pour les notes sans dossier, par identifiant de note. */
export const inboxSuggestions = writable<Map<string, FolderSuggestion[]>>(new Map());

let inboxTimer: ReturnType<typeof setTimeout> | null = null;

export async function refreshInbox(): Promise<void> {
  try {
    const items: InboxItem[] = await api.inbox();
    inboxSuggestions.set(new Map(items.map((i) => [i.noteId, i.suggestions])));
  } catch (err) {
    console.warn(tr('Folder suggestions unavailable:'), err);
  }
}

/** Recalcule les propositions sans bruit (après une saisie, un rangement…). */
export function scheduleInboxRefresh(delayMs = 1200): void {
  if (inboxTimer !== null) clearTimeout(inboxTimer);
  inboxTimer = setTimeout(() => {
    inboxTimer = null;
    void refreshInbox();
  }, delayMs);
}

/** Accepte une proposition : range la note dans le dossier proposé. */
export const acceptSuggestion = (noteId: string, folderId: string): Promise<boolean> =>
  moveNotesTo([noteId], folderId);

/**
 * Range d'un coup toutes les notes dont la proposition est « fiable ». Renvoie le
 * nombre de notes rangées ; les autres restent dans la boîte, à décider une à une.
 */
export async function acceptAllConfident(): Promise<number> {
  const byFolder = new Map<string, string[]>();
  for (const [noteId, list] of get(inboxSuggestions)) {
    const top = list[0];
    if (top && top.confidence === 'high') (byFolder.get(top.folderId) ?? byFolder.set(top.folderId, []).get(top.folderId)!).push(noteId);
  }
  let moved = 0;
  for (const [folderId, ids] of byFolder) {
    if (await moveNotesTo(ids, folderId)) moved += ids.length;
  }
  return moved;
}

/** Rejoue l'écriture en attente après un échec (CDC §3.5). */
export async function retrySave(): Promise<void> {
  await saveQueue.flush();
}

export function clearSearch(): void {
  searchQuery.set('');
  remoteSearchHits.set(null);
}

// ---------------------------------------------------------------------------
// Export / sauvegarde (cahier des charges §3.7)
// ---------------------------------------------------------------------------

/** Message de résultat de transfert, affiché discrètement puis effacé. */
export const transferNotice = writable<{ kind: 'info' | 'error'; text: string } | null>(null);

let transferNoticeTimer: ReturnType<typeof setTimeout> | null = null;

function notifyTransfer(kind: 'info' | 'error', text: string): void {
  transferNotice.set({ kind, text });
  if (transferNoticeTimer !== null) clearTimeout(transferNoticeTimer);
  transferNoticeTimer = setTimeout(() => {
    transferNotice.set(null);
    transferNoticeTimer = null;
  }, 6000);
}

function transferErrorText(err: unknown): string {
  return err instanceof Error ? err.message : tr('the operation failed');
}

/** Exporte la note sélectionnée en Markdown autonome. */
export async function exportSelectedNote(): Promise<void> {
  const id = get(selectedNoteId);
  if (!id) return;
  await flushSave();
  try {
    const done = await api.exportNote(id);
    if (done) notifyTransfer('info', tr('Note exported as Markdown.'));
  } catch (err) {
    notifyTransfer('error', tr('Export failed: {reason}', { reason: transferErrorText(err) }));
  }
}

/** Archive toutes les notes avec leur manifeste (§3.7). */
export async function exportAllNotes(): Promise<void> {
  await flushSave();
  try {
    const done = await api.exportAllNotes();
    if (done) notifyTransfer('info', tr('Export archive created.'));
  } catch (err) {
    notifyTransfer('error', tr('Export failed: {reason}', { reason: transferErrorText(err) }));
  }
}

/** Sauvegarde complète vérifiable de la base (VACUUM INTO, ADR-004). */
export async function createBackup(): Promise<void> {
  // La sauvegarde lit la base : la dernière saisie doit y être.
  const complete = await flushSave();
  try {
    const done = await api.createBackup();
    if (done && complete) notifyTransfer('info', tr('Backup created.'));
    else if (done) {
      notifyTransfer('error', tr('Backup created, but without your latest changes: they could not be saved.'));
    }
  } catch (err) {
    notifyTransfer('error', tr('Backup failed: {reason}', { reason: transferErrorText(err) }));
  }
}

/** Sauvegarde validée, en attente de confirmation avant écrasement. */
export const restorePreview = writable<RestorePreview | null>(null);

/**
 * Choix de la sauvegarde à restaurer : ouvre le sélecteur système et
 * valide l'archive SANS rien écrire. La confirmation porte ensuite sur un
 * fichier identifié, daté et compté — jamais sur une action aveugle
 * (ADR-004). Une archive corrompue ou trop récente est refusée ici.
 */
export async function chooseBackupToRestore(): Promise<void> {
  try {
    const preview = await api.inspectBackup();
    if (!preview.path) return; // sélecteur annulé
    restorePreview.set(preview);
  } catch (err) {
    notifyTransfer('error', tr('Backup refused: {reason}', { reason: transferErrorText(err) }));
  }
}

/** Restaure la sauvegarde confirmée puis recharge les données visibles. */
export async function restoreBackup(): Promise<void> {
  const preview = get(restorePreview);
  restorePreview.set(null);
  if (!preview) return;
  try {
    // Aucune écriture différée ne doit subsister : elle pourrait se
    // déclencher pendant la restauration et écrire dans la base restaurée.
    if (!(await flushSave())) {
      throw new Error(
        tr('some changes could not be saved. Copy your text, then try again or restart NoteCore')
      );
    }
    const safetyPath = await api.restoreBackup(preview.path);
    await initWorkspace();
    selectedNoteId.set(null);
    currentView.set({ kind: 'all' });
    searchQuery.set('');
    remoteSearchHits.set(null);
    // La copie de sécurité est annoncée : aucun fichier n'est écrit en
    // silence sur le disque de l'utilisateur.
    notifyTransfer(
      'info',
      safetyPath
        ? tr('Backup restored. Your previous data is kept in {path}.', { path: safetyPath })
        : tr('Backup restored.')
    );
  } catch (err) {
    notifyTransfer('error', tr('Restore failed: {reason}', { reason: transferErrorText(err) }));
  }
}
