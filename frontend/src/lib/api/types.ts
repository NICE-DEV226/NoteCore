/**
 * Types de transport entre le frontend et le backend.
 * Ils reflètent le modèle de données du cahier des charges (§7)
 * et la source de vérité SQLite (ADR-002).
 */

export interface Note {
  id: string;
  title: string;
  content: string;
  /** Dossier de rattachement, facultatif (null = racine). */
  folderId: string | null;
  /**
   * État favori / épinglé. Le CDC emploie les deux termes pour la même
   * notion (cahier des charges §3.1 « un état favori ou épinglé ») : un seul champ
   * `is_pinned` représente cette notion, affichée comme « favoris ».
   */
  isPinned: boolean;
  /** Titres d'étiquettes dénormalisés pour l'affichage. */
  tags: string[];
  /** Dates au format UTC normalisé (ARCHITECTURE.md §4). */
  createdAt: string;
  updatedAt: string;
  /**
   * Date de mise à la corbeille (RFC 3339), absente pour une note
   * active. Une note à la corbeille n'apparaît ni dans les listes ni
   * dans la recherche, mais garde tout : restauration complète possible.
   */
  deletedAt?: string;
}

/** Version enregistrée d'une note (métadonnées, sans le contenu). */
export interface NoteVersionInfo {
  id: string;
  title: string;
  createdAt: string;
  /** Longueur du contenu en caractères. */
  chars: number;
}

/** Version complète, pour prévisualisation ou restauration. */
export interface NoteVersion extends NoteVersionInfo {
  content: string;
}

/** Résultat de recherche renvoyé par le backend (ADR-003 : extraits
 * déjà structurés côté Go, requête côte front bornée). */
export interface SearchHit {
  noteId: string;
  title: string;
  /** Extrait pertinent construit par le backend (snippet FTS, ADR-003). */
  excerpt: string;
  updatedAt?: string;
  /** "attachment" : le résultat vient d'une pièce jointe texte indexée. */
  kind?: string;
  attachmentId?: string;
  attachmentName?: string;
}

export interface Folder {
  id: string;
  /** Dossier parent (null = racine). Dossiers imbriqués, ADR-009. */
  parentId?: string | null;
  name: string;
  /** Couleur du dossier (utils/covers.ts) ; absente ou vide = celle du parent. */
  color?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Pièce jointe locale d'une note (ADR-006). Les octets vivent dans
 * SQLite ; l'interface ne manipule que les métadonnées et une référence
 * `attachment:<id>` dans le Markdown.
 */
export interface Attachment {
  id: string;
  noteId: string;
  filename: string;
  mime: string;
  size: number;
  createdAt: string;
}

/** Octets d'une pièce jointe, transportés en base64 par le pont Wails. */
export interface AttachmentData {
  mime: string;
  filename: string;
  dataBase64: string;
}

/**
 * Description d'une sauvegarde choisie par l'utilisateur, établie AVANT
 * toute écriture (cahier des charges §3.7) : la confirmation de
 * restauration porte sur un fichier identifié et daté.
 * `path` vide signifie que le sélecteur a été annulé.
 */
export interface RestorePreview {
  path: string;
  /** Nom du fichier choisi, pour l'identification. */
  name: string;
  /** Date de création de la sauvegarde (RFC 3339), si connue. */
  createdAt: string;
  schemaVersion: number;
  /** Nombre de notes de la sauvegarde (0 si l'information est absente). */
  notes: number;
}

/** Champs modifiables d'une note. */
export type NotePatch = Partial<
  Pick<Note, 'title' | 'content' | 'folderId' | 'isPinned' | 'tags'>
> & {
  /** Ne pas dater la note d'aujourd'hui : l'application la corrige, personne n'y travaille. */
  keepDate?: boolean;
};

/** États de sauvegarde exposés à l'interface (ARCHITECTURE.md §5). */
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

/** Vues de la barre latérale et de la liste des notes. */
export type View =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'inbox' }
  | { kind: 'folder'; folderId: string }
  | { kind: 'tag'; tag: string };

// --- révision espacée (ADR-007) ---------------------------------------------

/** Délais proposés pour chaque réponse, déjà formulés par le backend. */
export interface ReviewIntervals {
  again: string;
  hard: string;
  good: string;
  easy: string;
}

/** Carte à réviser : recto et verso sont du Markdown dérivé de la note. */
export interface ReviewCard {
  id: string;
  noteId: string;
  noteTitle: string;
  kind: 'cloze' | 'qa';
  front: string;
  back: string;
  /** 0 nouvelle, 1 apprentissage, 2 révision, 3 ré-apprentissage. */
  state: number;
  reps: number;
  intervals: ReviewIntervals;
}

/** A card in the list of all cards, with its place in the note it is written in. */
export interface CardEntry {
  id: string;
  noteId: string;
  key: string;
  kind: 'cloze' | 'qa';
  front: string;
  back: string;
  /** 0: never seen. */
  state: number;
  /** Next review (RFC 3339), empty when never seen. */
  due: string;
  /** Lines of the note it comes from, from 0. */
  lines: number[];
}

export interface ReviewStats {
  due: number;
  new: number;
  total: number;
  reviewedToday: number;
  /** Prochaine échéance (RFC 3339) quand rien n'est dû maintenant. */
  nextDue: string;
  streak: number;
  /** Réponses par jour sur 14 jours, du plus ancien au plus récent. */
  activity: number[];
}

export interface MasteryRow {
  kind: 'folder' | 'tag';
  id: string;
  label: string;
  cards: number;
  learned: number;
  due: number;
  /** Probabilité moyenne de se souvenir, de 0 à 1. */
  retention: number;
}

/** État de mémoire d'une carte, sans son texte. */
export interface MemoryCard {
  noteId: string;
  /** Vide : note sans dossier. */
  folderId: string;
  /** Stabilité FSRS en jours ; 0 si la carte n'a jamais été apprise. */
  stability: number;
  /** Dernière réponse (RFC 3339) ; vide si la carte n'a jamais été apprise. */
  seen: string;
}

/** Cartes et courbe d'oubli : R = (1 + factor × jours / stability) ^ decay. */
export interface MemoryMap {
  decay: number;
  factor: number;
  cards: MemoryCard[];
}

/** What a review session is about: one note, one folder with its subfolders, or everything when empty. */
export interface ReviewScope {
  noteId?: string;
  folderId?: string;
  /** Start of the session (ISO, UTC): also brings the cards that are not due, each of them once. */
  since?: string;
}

/** Cards of a scope, without the daily limit of new cards. */
export interface ReviewCounts {
  total: number;
  due: number;
  new: number;
  /** Learned and not due; with `since`, those not seen since then. */
  ahead: number;
  /** Next deadline (RFC 3339) when nothing is due. */
  nextDue: string;
}

export interface ReviewSettings {
  newPerDay: number;
  retention: number;
}

/** Note de la réponse donnée à une carte. */
export type ReviewRating = 1 | 2 | 3 | 4;

/** Où l'application range les données de l'utilisateur (guide de prise en main). */
export interface AppInfo {
  os: 'linux' | 'windows' | 'darwin' | string;
  dataDir: string;
  databasePath: string;
}

// --- fichiers joints et partage hors connexion (ADR-006, ADR-008) -----------

/** Pièce jointe avec la note qui la porte (vue « Fichiers »). */
export interface AttachmentRef extends Attachment {
  noteTitle: string;
  folderId?: string | null;
}

export interface ArchiveEntry {
  name: string;
  size: number;
  isDir: boolean;
}

export interface ArchiveListing {
  entries: ArchiveEntry[];
  truncated: boolean;
}

export type ShareScope = 'note' | 'folder' | 'all';
export type ShareFormat = 'notecore' | 'markdown';

export interface ShareOptions {
  scope: ShareScope;
  id: string;
  format: ShareFormat;
  passphrase: string;
}

export interface ShareSaved {
  saved: boolean;
  path: string;
  notes: number;
  attachments: number;
  encrypted: boolean;
}

export interface LanShare {
  urls: string[];
  filename: string;
  size: number;
  expiresAt: string;
  encrypted: boolean;
  notes: number;
  attachments: number;
}

export interface ShareStatus {
  state: 'idle' | 'waiting' | 'downloaded' | 'expired' | 'stopped';
  urls?: string[];
  filename?: string;
  size?: number;
  expiresAt?: string;
}

export interface ImportReport {
  imported: number;
  skipped: number;
  renamed: number;
  foldersCreated: number;
  attachments: number;
  attachmentsSkipped: number;
  titles: string[];
}

export interface ImportResult {
  cancelled: boolean;
  needsPassphrase: boolean;
  wrongPassphrase: boolean;
  pendingId: string;
  report: ImportReport;
}

// --- rangement intelligent (ADR-009) ----------------------------------------

export type SuggestionConfidence = 'high' | 'medium' | 'low';

/** Dossier proposé pour une note, avec ce qui motive la proposition. */
export interface FolderSuggestion {
  folderId: string;
  /** Noms de la racine jusqu'au dossier. */
  path: string[];
  score: number;
  confidence: SuggestionConfidence;
  /** Étiquettes partagées avec le dossier. */
  tags: string[];
  /** Mots qui motivent la proposition. */
  terms: string[];
}

export interface InboxItem {
  noteId: string;
  suggestions: FolderSuggestion[];
}

// --- modèles de dossiers (ADR-009) ------------------------------------------

/** Un dossier à créer, avec ses sous-dossiers. */
export interface FolderSpec {
  name: string;
  children?: FolderSpec[];
}

export interface TreeResult {
  created: Folder[];
  /** Dossiers déjà présents au bon endroit, réutilisés. */
  existing: number;
  rootIds: string[];
}

// --- vérification de mise à jour -------------------------------------------

export interface UpdateInfo {
  current: string;
  latest: string;
  available: boolean;
  url: string;
  name: string;
}

/** Résultat d'une installation de mise à jour dans l'application. */
export interface UpdateResult {
  /** Stratégie utilisée : local, system, pacman, deb, windows, macos, manual. */
  method: string;
  message: string;
  /** Vrai si l'application se ferme pour laisser place à la nouvelle version. */
  restart: boolean;
}
