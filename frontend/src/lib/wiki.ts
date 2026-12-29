/**
 * Liens « wiki » `[[titre de note]]` et backlinks, calculés côté client :
 * le store `notes` contient déjà toutes les notes actives avec leur
 * contenu, aucune requête supplémentaire n'est nécessaire.
 *
 * Sémantique : la cible est le TITRE de la note, comparé sans tenir
 * compte de la casse ni des espaces. Renommer une note réécrit les liens
 * vers elle (stores/workspace.ts). `[[titre|alias]]` affiche
 * l'alias. Un doublon de titre se résout vers la note la plus
 * récemment modifiée — déterministe, et cohérent entre le lien et le
 * backlink (les deux passent par la même fonction de résolution).
 */
import type { Note } from './api/types';

export interface WikiLink {
  /** Cible brute, telle qu'écrite entre les crochets. */
  target: string;
  /** Texte affiché : l'alias s'il est fourni, sinon la cible. */
  label: string;
}

// [[cible]] ou [[cible|alias]] — pas de saut de ligne ni de crochet dans la
// cible : `linkName` les retire du titre. Dans un tableau, la barre s'écrit « \| ».
const WIKI_RE = /\[\[([^\][|\n]+?)(?:\\?\|([^\][\n]*?))?\]\]/g;

/** Toutes les cibles `[[…]]` d'un contenu, dans l'ordre, sans doublon. */
export function extractWikiLinks(content: string): WikiLink[] {
  const seen = new Set<string>();
  const out: WikiLink[] = [];
  for (const m of content.matchAll(WIKI_RE)) {
    const target = m[1].trim();
    if (!target || seen.has(target.toLowerCase())) continue;
    seen.add(target.toLowerCase());
    out.push({ target, label: (m[2] ?? target).trim() || target });
  }
  return out;
}

/** Titre tel qu'il s'écrit dans un lien : sans les signes qui fermeraient le lien. */
export function linkName(title: string): string {
  return title.replace(/[[\]|\s]+/g, ' ').trim();
}

/** Ce qui se compare : ni la casse, ni les espaces, ni les signes retirés ne comptent. */
const key = (title: string): string => linkName(title).toLowerCase();

/** Notes par titre. En cas d'homonymes, la plus récemment modifiée gagne. */
function byTitle(notes: Note[]): Map<string, Note> {
  const index = new Map<string, Note>();
  for (const n of notes) {
    const k = key(n.title);
    const known = index.get(k);
    if (k && (!known || n.updatedAt > known.updatedAt)) index.set(k, n);
  }
  return index;
}

/** La note que désigne un lien, ou `null`. */
export function resolveNoteByTitle(target: string, notes: Note[]): Note | null {
  return byTitle(notes).get(key(target)) ?? null;
}

// Une note est remplacée, jamais modifiée sur place : ses liens restent valables
// tant que l'objet existe. Sans cela, chaque frappe relirait toutes les notes.
const known = new WeakMap<Note, WikiLink[]>();
function linksOf(note: Note): WikiLink[] {
  let links = known.get(note);
  if (!links) known.set(note, (links = note.content.includes('[[') ? extractWikiLinks(note.content) : []));
  return links;
}

const plain = (text: string): string => key(text.normalize('NFD').replace(/\p{M}/gu, ''));

/** Notes dont le titre contient `query`, sans égard aux accents : celles qui commencent ainsi d'abord, puis les plus récentes. */
export function findNotes(query: string, notes: Note[], max = 8): Note[] {
  const wanted = plain(query);
  const rank = (title: string): number => (title.startsWith(wanted) ? 0 : title.includes(` ${wanted}`) ? 1 : 2);
  return notes
    .map((note) => ({ note, title: plain(note.title) }))
    .filter(({ title }) => title && title.includes(wanted))
    .sort((a, b) => rank(a.title) - rank(b.title) || b.note.updatedAt.localeCompare(a.note.updatedAt))
    .slice(0, max)
    .map(({ note }) => note);
}

/** Liens sortants de `note` : cibles résolues vers les notes visées. */
export function outgoingLinks(note: Note, notes: Note[]): { link: WikiLink; note: Note }[] {
  const out: { link: WikiLink; note: Note }[] = [];
  const index = byTitle(notes);
  for (const link of linksOf(note)) {
    const target = index.get(key(link.target));
    if (target) out.push({ link, note: target });
  }
  return out;
}

/**
 * Backlinks : les autres notes dont un `[[…]]` se résout vers `note`.
 * Le self-lien est ignoré (une note qui se cite elle-même n'apporte
 * rien). La comparaison porte sur l'identifiant résolu, pas sur le
 * texte : « [[ Ma note ]] » et « [[ma note]] » comptent pour la même.
 */
export function backlinksFor(note: Note, notes: Note[]): Note[] {
  const wanted = key(note.title);
  // Un homonyme plus récent reçoit les liens à sa place.
  if (byTitle(notes).get(wanted)?.id !== note.id) return [];
  return notes.filter((n) => n.id !== note.id && linksOf(n).some((l) => key(l.target) === wanted));
}

/** Le texte, une fois la note `from` renommée `to`. L'alias d'un lien reste. */
export function renameLinks(content: string, from: string, to: string): string {
  const wanted = key(from);
  const name = linkName(to);
  if (!wanted || !name) return content;
  return content.replace(WIKI_RE, (link: string, target: string) =>
    key(target) === wanted ? `[[${name}${link.slice(2 + target.length)}` : link
  );
}
