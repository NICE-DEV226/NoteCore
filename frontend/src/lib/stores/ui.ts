/**
 * État purement visuel de la fenêtre : panneaux ouverts, mode de l'éditeur.
 * Rien ici n'est une donnée de l'utilisateur ; le mode d'édition est mémorisé
 * localement (navigateur), comme l'amorce du thème, pour ne pas solliciter la
 * base à chaque changement de présentation.
 */

import { derived, writable } from 'svelte/store';

export type EditorMode = 'edit' | 'split' | 'preview' | 'mindmap';

const MODE_KEY = 'notecore.editorMode';

function readMode(): EditorMode {
  try {
    const stored = localStorage.getItem(MODE_KEY);
    if (stored === 'edit' || stored === 'split' || stored === 'preview') return stored;
  } catch {
    /* stockage indisponible : valeur par défaut */
  }
  return 'edit';
}

export const editorMode = writable<EditorMode>(readMode());

editorMode.subscribe((mode) => {
  // La carte se regarde pour une note donnée ; ce n'est pas une façon d'écrire.
  if (mode === 'mindmap') return;
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* sans conséquence */
  }
});

/** Une autre note s'ouvre : la carte se ferme, et une note neuve s'ouvre prête à écrire. */
export function modeForNote(fresh: boolean): void {
  editorMode.update((mode) => {
    if (mode === 'mindmap') mode = readMode();
    return fresh && mode === 'preview' ? 'edit' : mode;
  });
}

/**
 * Ce que montre la zone principale quand aucune note n'est ouverte. Une seule
 * valeur, donc une seule destination à la fois ; seule « notes » a la liste à côté.
 */
export type Page = 'home' | 'notes' | 'tasks' | 'review' | 'files' | 'trash';
export const page = writable<Page>('home');

/** Endroit où poser le curseur dans la note qu'on ouvre. */
export const openAt = writable<{ noteId: string; at: number } | null>(null);

/** Palette de commandes (Ctrl/Cmd+K). */
export const paletteOpen = writable(false);

/** Fenêtre des paramètres (Ctrl/Cmd+,). */
export const settingsOpen = writable(false);

function persistedBool(key: string): ReturnType<typeof writable<boolean>> {
  let initial = false;
  try {
    const stored = localStorage.getItem(key);
    if (stored === '0') initial = false;
    else if (stored === '1') initial = true;
  } catch {
    /* stockage indisponible : défaut */
  }
  const store = writable(initial);
  store.subscribe((v) => {
    try {
      localStorage.setItem(key, v ? '1' : '0');
    } catch {
      /* sans conséquence */
    }
  });
  return store;
}

/** Mode concentration : seule la zone d'écriture reste visible. */
export const focusMode = writable(false);

/** Barre latérale réduite à un rail, liste masquée (persisté comme le mode). */
export const sidebarCollapsed = persistedBool('notecore.sidebarRail');
export const listCollapsed = persistedBool('notecore.listHidden');

/**
 * Fenêtre étroite (demi-écran) : la barre latérale passe en rail d'elle-même,
 * sans toucher au réglage. L'ouvrir à la main l'emporte jusqu'au prochain
 * changement de largeur.
 */
const narrow = writable(false);
if (typeof window !== 'undefined' && window.matchMedia) {
  const query = window.matchMedia('(max-width: 1080px)');
  narrow.set(query.matches);
  query.addEventListener('change', (e) => narrow.set(e.matches));
}
export const sidebarRail = derived([sidebarCollapsed, narrow], ([$collapsed, $narrow]) => $collapsed || $narrow);

export function setSidebarRail(rail: boolean): void {
  narrow.set(false);
  sidebarCollapsed.set(rail);
}

/** Boîte de partage : ce qu'elle propose de partager (note ouverte, dossier, tout). */
export const shareDialog = writable<{ scope: 'note' | 'folder' | 'all'; id: string } | null>(null);

/** Boîte d'import : depuis un fichier ou un autre appareil du réseau local. */
export const importOpen = writable(false);

/** Ce qui est en train d'être glissé (notes ou dossier), lisible pendant le survol. */
export const dragging = writable<{ kind: 'notes' | 'folder'; ids: string[] } | null>(null);

/** Sélecteur de dossier (déplacer des notes ou un dossier). */
export const folderPicker = writable<{
  title: string;
  /** Dossiers interdits comme destination (un dossier et son sous-arbre). */
  exclude: string[];
  current: string | null;
  rootLabel: string;
  onpick: (folderId: string | null) => void;
} | null>(null);

/** Boîte « Nouveau dossier » (modèles de dossiers) ; parentId = dossier d'accueil proposé. */
export const templateDialog = writable<{ parentId: string | null } | null>(null);
