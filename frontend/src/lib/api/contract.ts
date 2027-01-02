import type {
  FolderSpec,
  TreeResult,
  FolderSuggestion,
  InboxItem,
  ArchiveListing,
  AttachmentRef,
  ImportResult,
  LanShare,
  ShareOptions,
  ShareSaved,
  ShareStatus,
  AppInfo,
  MasteryRow,
  MemoryMap,
  ReviewCard,
  ReviewCounts,
  ReviewRating,
  ReviewScope,
  ReviewSettings,
  ReviewStats,
  Attachment,
  AttachmentData,
  CardEntry,
  Folder,
  Note,
  NotePatch,
  NoteVersion,
  NoteVersionInfo,
  RestorePreview,
  SearchHit,
  UpdateInfo,
  UpdateResult
} from './types';

/**
 * Contrat unique entre l'interface et le backend (ARCHITECTURE.md §2).
 * Le frontend n'appelle jamais SQL ni le système de fichiers directement :
 * il passe uniquement par cette interface, implémentée
 * - en phase 1 par un mock en mémoire ;
 * - à partir du backend Go, par les bindings Wails.
 */
export interface NoteCoreApi {
  listNotes(): Promise<Note[]>;
  listFolders(): Promise<Folder[]>;

  createNote(data: { title?: string; folderId?: string | null }): Promise<Note>;
  updateNote(id: string, patch: NotePatch): Promise<Note>;
  /**
   * Met la note à la corbeille : elle disparaît des listes et de la
   * recherche mais n'est pas détruite (rien n'est perdu, §3.1).
   */
  deleteNote(id: string): Promise<void>;

  // --- corbeille ---

  /** Notes mises de côté, en attente de restauration ou de destruction. */
  listTrashedNotes(): Promise<Note[]>;
  /** Sort une note de la corbeille, avec tout ce qu'elle contenait. */
  restoreNote(id: string): Promise<Note>;
  /** Détruit définitivement une note de la corbeille (pièces jointes et cartes comprises). */
  deleteNoteForever(id: string): Promise<void>;
  /** Vide la corbeille ; renvoie le nombre de notes détruites. */
  emptyTrash(): Promise<number>;

  // --- historique de versions ---

  /** États sauvegardés de la note, du plus récent au plus ancien. */
  listNoteVersions(noteId: string): Promise<NoteVersionInfo[]>;
  /** Contenu complet d'une version (prévisualisation). */
  getNoteVersion(versionId: string): Promise<NoteVersion>;
  /** Rétablit une version ; l'état courant devient lui-même une version. */
  restoreNoteVersion(noteId: string, versionId: string): Promise<Note>;

  /** Crée un dossier, à la racine ou dans `parentId` (dossiers imbriqués, ADR-009). */
  createFolder(name: string, parentId?: string | null): Promise<Folder>;
  /** Applique un modèle de dossiers : crée une structure de dossiers, tout ou rien (les dossiers existants sont réutilisés). */
  createFolderTree(parentId: string | null, tree: FolderSpec[]): Promise<TreeResult>;
  /** Déplace un dossier et tout son contenu sous un autre (null = racine). */
  moveFolder(id: string, parentId: string | null): Promise<void>;
  /** Range plusieurs notes d'un coup, tout ou rien (null = sans dossier). */
  moveNotes(noteIds: string[], folderId: string | null): Promise<void>;
  /** Dossiers proposés pour une note, d'après ce qui est déjà rangé. */
  suggestFolders(noteId: string): Promise<FolderSuggestion[]>;
  /** Notes sans dossier, avec leurs meilleures propositions. */
  inbox(): Promise<InboxItem[]>;
  renameFolder(id: string, name: string): Promise<Folder>;
  /** Change la couleur d'un dossier ('' = celle du parent). */
  setFolderColor(id: string, color: string): Promise<void>;
  /**
   * Supprime un dossier. Conformément au cahier des charges §3.2, la suppression
   * ne doit jamais entraîner la perte silencieuse des notes : elles
   * repassent à la racine (ON DELETE SET NULL côté SQLite).
   * Renvoie les notes déplacées.
   */
  deleteFolder(id: string): Promise<Note[]>;

  /** Renomme une étiquette dans toutes les notes ; un nom déjà pris fusionne les deux. */
  renameTag(from: string, to: string): Promise<void>;
  /** Retire une étiquette de toutes les notes, qui restent. */
  deleteTag(tag: string): Promise<void>;

  /** Recherche full-text côté moteur (titre, contenu, étiquettes). */
  searchNotes(query: string): Promise<SearchHit[]>;

  // --- ouverture / upgrade (cahier des charges §11, critère 12) ---

  /**
   * Copie de la base conservée avant une migration de schéma appliquée à
   * ce lancement. Chaîne vide : rien n'a bougé, les données sont
   * directement celles de la version précédente.
   */
  startupReport(): Promise<string>;

  // --- export / sauvegarde (cahier des charges §3.7) ---

  /**
   * Exporte une note en Markdown autonome. Le chemin de destination est
   * choisi par le dialog système ; renvoie false si annulé.
   */
  exportNote(id: string): Promise<boolean>;
  /**
   * Archive toutes les notes (Markdown + manifeste) dans un .zip.
   * Renvoie false si le dialog est annulé.
   */
  exportAllNotes(): Promise<boolean>;
  /**
   * Produit une sauvegarde vérifiable de la base complète.
   * Renvoie false si le dialog est annulé.
   */
  createBackup(): Promise<boolean>;
  /**
   * Ouvre le sélecteur de fichier et valide la sauvegarde choisie SANS
   * rien écrire. Un `path` vide signifie que l'utilisateur a annulé ;
   * une archive corrompue ou incompatible est refusée ici, avant toute
   * confirmation.
   */
  inspectBackup(): Promise<RestorePreview>;
  /**
   * Restaure la sauvegarde préalablement inspectée (chemin absolu) et
   * renvoie le chemin de la copie de sécurité des données remplacées.
   */
  restoreBackup(path: string): Promise<string>;

  // --- préférences (cahier des charges §3.6) ---

  /**
   * Tous les réglages locaux, lus dans la table `settings` de SQLite.
   * Le frontend n'utilise plus le stockage du navigateur comme source
   * de vérité : les préférences survivent au redémarrage.
   */
  getSettings(): Promise<Record<string, string>>;
  /** Enregistre (ou remplace) un réglage local. */
  setSetting(key: string, value: string): Promise<void>;

  // --- export Markdown unidirectionnel ---

  /** Dossier configuré pour le miroir .md ("" = désactivé). */
  markdownExportDir(): Promise<string>;
  /** Ouvre le dialogue système de dossier ; "" = annulé. */
  chooseMarkdownExportDir(): Promise<string>;
  /** Fixe ou efface ("") le dossier d'export. */
  setMarkdownExportDir(dir: string): Promise<void>;

  // --- pièces jointes (ADR-006) ---

  /**
   * Ajoute une pièce jointe à une note. Les octets sont encodés en
   * base64 (le pont Wails ne transporte pas de binaire). Le backend
   * borne la taille et assainit le nom.
   */
  addAttachment(
    noteId: string,
    filename: string,
    mime: string,
    dataBase64: string
  ): Promise<Attachment>;
  /** Métadonnées des pièces jointes d'une note (sans les octets). */
  listAttachments(noteId: string): Promise<Attachment[]>;
  /** Octets d'une pièce jointe (aperçu d'image). */
  readAttachment(id: string): Promise<AttachmentData>;
  /** Supprime une pièce jointe. */
  deleteAttachment(id: string): Promise<void>;
  /** Enregistre une pièce jointe sur le disque (fichiers non-images). */
  saveAttachment(id: string): Promise<boolean>;

  /** Système et dossier des données, pour le guide de prise en main. */
  appInfo(): Promise<AppInfo>;

  /** Dernière version publiée (GitHub) comparée à celle-ci ; erreur = hors ligne ou API muette. */
  checkForUpdate(): Promise<UpdateInfo>;

  /**
   * Télécharge, vérifie et installe la dernière release selon le mode
   * d'installation détecté. Long : la progression arrive via
   * onUpdateProgress. Redémarre l'application quand c'est possible.
   */
  applyUpdate(): Promise<UpdateResult>;

  /** Écoute la progression du téléchargement (0-100) ; retourne la fonction d'arrêt. */
  onUpdateProgress(listener: (percent: number) => void): () => void;

  // --- fermeture de la fenêtre ---

  /** La fenêtre va se fermer : écrire, puis confirmClose ou cancelClose. */
  onCloseRequest(listener: () => void): () => void;
  confirmClose(): Promise<void>;
  cancelClose(): Promise<void>;

  // --- fichiers joints : parcourir, ouvrir, lire (ADR-006) ---

  /** Toutes les pièces jointes, avec la note qui les porte. */
  listAllAttachments(): Promise<AttachmentRef[]>;
  /** Les PDF dont le texte n'est pas encore cherchable. */
  unreadPdfs(): Promise<string[]>;
  savePdfText(id: string, pages: string[]): Promise<void>;
  /** La page d'un PDF qui répond le mieux à une recherche ; 0 si aucune. */
  pdfPage(id: string, query: string): Promise<number>;
  /** Contenu d'une archive .zip jointe, sans rien extraire. */
  listArchive(id: string): Promise<ArchiveListing>;
  /** Ouvre la pièce jointe avec l'application du système (refusé pour les exécutables). */
  openAttachment(id: string): Promise<void>;

  // --- partage hors connexion et import (ADR-008) ---

  shareToFile(options: ShareOptions): Promise<ShareSaved>;
  shareStart(options: ShareOptions): Promise<LanShare>;
  shareStatus(): Promise<ShareStatus>;
  shareStop(): Promise<void>;
  importFromFile(): Promise<ImportResult>;
  /** Importe un dossier entier de fichiers .md (sous-dossiers → dossiers). */
  importMarkdownFolder(): Promise<ImportResult>;
  importFromUrl(url: string): Promise<ImportResult>;
  importPending(id: string, passphrase: string): Promise<ImportResult>;
  cancelPending(): Promise<void>;

  /** Ouvre une adresse http(s) ou mailto dans le navigateur du système. */
  openExternal(url: string): Promise<void>;

  // --- révision espacée (ADR-007) ---

  reviewStats(): Promise<ReviewStats>;
  /** Prochaine carte à réviser, ou null s'il n'y en a plus pour l'instant. */
  reviewNext(scope: ReviewScope): Promise<ReviewCard | null>;
  /** Every card, those of a note together and in the order of its text. */
  reviewCards(): Promise<CardEntry[]>;
  reviewCount(scope: ReviewScope): Promise<ReviewCounts>;
  reviewAnswer(cardId: string, rating: ReviewRating): Promise<void>;
  /** Annule la dernière réponse ; renvoie la carte concernée (null si rien à annuler). */
  reviewUndo(): Promise<ReviewCard | null>;
  reviewMastery(): Promise<MasteryRow[]>;
  /** État de mémoire de toutes les cartes actives, dans un ordre stable. */
  reviewMemory(): Promise<MemoryMap>;
  reviewSettings(): Promise<ReviewSettings>;
  setReviewSettings(newPerDay: number, retention: number): Promise<void>;
}
