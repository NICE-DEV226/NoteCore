/**
 * Modèles de dossiers (ADR-009) : une structure de dossiers décrite par un texte
 * indenté, que l'utilisateur peut modifier avant de la créer. Fonctions pures,
 * testables sans interface.
 *
 *   {nom}              ← « {nom} » est remplacé par le nom saisi
 *     Cours            ← chaque niveau d'indentation = un niveau de dossier
 *     TD
 *       Séance 1
 */

import type { FolderSpec } from '../api/types';
import { tr } from '../i18n.ts';

export interface FolderTemplate {
  id: string;
  label: string;
  hint: string;
  text: string;
  /** Modèle créé par l'utilisateur (supprimable). */
  custom?: boolean;
}

/** Replaced by the typed name. Templates saved in either language keep working. */
export const NAME_PLACEHOLDER = tr('{name}');
export const NAME_HOLE = /\{(?:name|nom)\}/g;

export const BUILTIN_TEMPLATES: FolderTemplate[] = [
  { id: 'seul', label: tr('Empty'), hint: tr('Just the folder'), text: NAME_PLACEHOLDER },
  { id: 'projet', label: tr('Project'), hint: tr('From specification to documentation'), text: tr('{name}\n  Specification\n  Design\n  Development\n  Documentation\n  Meetings') },
  { id: 'recherche', label: tr('Research'), hint: tr('From bibliography to writing'), text: tr('{name}\n  Bibliography\n  Hypotheses\n  Method\n  Data\n  Results\n  Writing') },
  { id: 'equipe', label: tr('Team'), hint: tr('Meetings, decisions, procedures'), text: tr('{name}\n  Meetings\n  Decisions\n  Procedures\n  Documentation') },
  { id: 'matiere', label: tr('Course'), hint: tr('Lectures, tutorials, labs, revision, exams'), text: tr('{name}\n  Lectures\n  Tutorials\n  Labs\n  Revision\n  Exams') },
  { id: 'matiere-simple', label: tr('Simple course'), hint: tr('Lectures, exercises, revision'), text: tr('{name}\n  Lectures\n  Exercises\n  Revision') },
  { id: 'semestre', label: tr('Term'), hint: tr('Several courses at once'), text: tr('{name}\n  Course 1\n    Lectures\n    Tutorials\n  Course 2\n    Lectures\n    Tutorials\n  Course 3\n    Lectures\n    Tutorials') },
  { id: 'annee', label: tr('Year'), hint: tr('Terms'), text: tr('{name}\n  Term 1\n  Term 2') }
];

export const MAX_NODES = 200;
export const MAX_NAME = 100;

export interface ParsedStructure {
  tree: FolderSpec[];
  total: number;
  /** Profondeur de la structure (un dossier seul : 1). */
  height: number;
  errors: string[];
}

const BULLET = /^(?:[-*•+]\s+)/;

/** Lit un texte indenté. `name` remplace « {nom} » ; `maxHeight` borne la profondeur. */
export function parseStructure(text: string, name: string, maxHeight = 8): ParsedStructure {
  const errors: string[] = [];
  const lines: { level: number; raw: string; n: number }[] = [];
  const src = text.replace(/\r\n?/g, '\n').split('\n');

  // Unité d'indentation : le plus petit retrait non nul (2 espaces par défaut).
  const indents = src
    .filter((l) => l.trim() !== '')
    .map((l) => (l.match(/^[ \t]*/)![0].replace(/\t/g, '  ')).length)
    .filter((n) => n > 0);
  const unit = indents.length > 0 ? Math.min(...indents) : 2;

  src.forEach((line, i) => {
    if (line.trim() === '') return;
    const indent = line.match(/^[ \t]*/)![0].replace(/\t/g, '  ').length;
    if (indent % unit !== 0) {
      errors.push(tr('Line {line}: uneven indentation (use {unit} spaces per level).', { line: i + 1, unit }));
      return;
    }
    lines.push({ level: indent / unit, raw: line.trim().replace(BULLET, ''), n: i + 1 });
  });

  const tree: FolderSpec[] = [];
  const stack: FolderSpec[][] = [tree];
  let total = 0;
  let height = 0;
  let prev = -1;
  const needsName = text.search(NAME_HOLE) >= 0;
  if (needsName && name.trim() === '') errors.push(tr('Give it a name: the template needs one (in place of “{name}”).'));

  for (const l of lines) {
    if (l.level > prev + 1) {
      errors.push(tr('Line {line}: a level cannot go more than one step deeper than the previous one.', { line: l.n }));
      continue;
    }
    const label = l.raw.replace(NAME_HOLE, () => name.trim()).trim();
    if (label === '') {
      errors.push(tr('Line {line}: empty folder name.', { line: l.n }));
      continue;
    }
    if ([...label].length > MAX_NAME) {
      errors.push(tr('Line {line}: name too long ({max} characters at most).', { line: l.n, max: MAX_NAME }));
      continue;
    }
    const node: FolderSpec = { name: label };
    stack.length = l.level + 1;
    const siblings = stack[l.level];
    siblings.push(node);
    node.children = [];
    stack[l.level + 1] = node.children;
    prev = l.level;
    total += 1;
    height = Math.max(height, l.level + 1);
  }
  if (lines.length === 0 && errors.length === 0) errors.push(tr('The template is empty.'));
  if (total > MAX_NODES) errors.push(tr('Too many folders ({total}, {max} at most).', { total, max: MAX_NODES }));
  if (height > maxHeight) errors.push(tr('Too many levels ({levels}): {max} at most here.', { levels: height, max: maxHeight }));

  const clean = (nodes: FolderSpec[]): FolderSpec[] =>
    nodes.map((n) => ({ name: n.name, ...(n.children && n.children.length ? { children: clean(n.children) } : {}) }));
  return { tree: clean(tree), total, height, errors };
}

/** Compte les dossiers de la structure qui existent déjà sous `parent` (réutilisés). */
export function countExisting(tree: FolderSpec[], siblingsOf: (path: string[]) => Set<string>, path: string[] = []): number {
  let n = 0;
  for (const node of tree) {
    const key = node.name.toLowerCase();
    const found = siblingsOf(path).has(key);
    if (found) n += 1;
    // Sous un dossier qui n'existe pas, rien ne peut exister.
    if (found && node.children) n += countExisting(node.children, siblingsOf, [...path, key]);
  }
  return n;
}

// --- modèles personnalisés : un par réglage (≤ 512 octets chacun) -----------------

export const CUSTOM_KEY_PREFIX = 'folders.tpl.';
export const MAX_CUSTOM = 6;
/** Taille maximale du texte d'un modèle enregistré (le réglage entier tient en 512 octets). */
export const MAX_CUSTOM_TEXT = 380;

export function encodeCustom(label: string, text: string): string {
  return JSON.stringify({ n: label.trim().slice(0, 30), t: text });
}

export function decodeCustom(key: string, raw: string): FolderTemplate | null {
  try {
    const v = JSON.parse(raw) as { n?: unknown; t?: unknown };
    if (typeof v.n === 'string' && typeof v.t === 'string' && v.n.trim() && v.t.trim()) {
      return { id: key, label: v.n, hint: tr('Your template'), text: v.t, custom: true };
    }
  } catch {
    /* réglage illisible : ignoré */
  }
  return null;
}

/** Première clé libre parmi folders.tpl.0 … folders.tpl.5, ou null si tout est pris. */
export function freeCustomKey(used: Iterable<string>): string | null {
  const taken = new Set(used);
  for (let i = 0; i < MAX_CUSTOM; i++) if (!taken.has(`${CUSTOM_KEY_PREFIX}${i}`)) return `${CUSTOM_KEY_PREFIX}${i}`;
  return null;
}
