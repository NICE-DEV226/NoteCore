/**
 * Couleurs des dossiers : un dossier racine a la
 * sienne, un sous-dossier prend celle de son parent. La liste est la même que
 * `notes.FolderColors` (Go) ; les teintes sont dans app.css (`[data-cover]`).
 */
import type { Folder } from '../api/types';
import { tr } from '../i18n.ts';

export const COVERS = ['bleu', 'rouge', 'vert', 'jaune', 'violet', 'turquoise', 'orange', 'rose'] as const;
export type Cover = (typeof COVERS)[number];

/** Folder colors are stored under their French name; this is what people read. */
export const COVER_NAMES: Record<Cover, string> = {
  bleu: tr('Blue'), rouge: tr('Red'), vert: tr('Green'), jaune: tr('Yellow'),
  violet: tr('Purple'), turquoise: tr('Turquoise'), orange: tr('Orange'), rose: tr('Pink')
};

const isCover = (c: unknown): c is Cover => (COVERS as readonly unknown[]).includes(c);

/** Couleur de repli d'un dossier racine sans couleur : stable d'une ouverture à l'autre. */
function fallback(id: string): Cover {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0;
  return COVERS[h % COVERS.length];
}

/** Couleur de chaque dossier, héritage compris. */
export function coverMap(folders: Folder[]): Map<string, Cover> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out = new Map<string, Cover>();
  for (const folder of folders) {
    let cur: Folder = folder;
    const seen = new Set<string>();
    while (!isCover(cur.color) && cur.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.parentId)!;
    }
    out.set(folder.id, isCover(cur.color) ? cur.color : fallback(cur.id));
  }
  return out;
}
