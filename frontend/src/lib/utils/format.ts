/**
 * Helpers de présentation du texte et des dates (dans la langue de l'interface).
 */
import { isProse, readBlocks } from '../editor/live/blocks.ts';
import { hiddenRanges, parseInline } from '../editor/live/inline.ts';
import { splitCells } from '../editor/markdown.ts';
import { questionBreak } from './cards.ts';
import { locale, tr } from '../i18n.ts';

const unitsMinutes: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['minute', 60_000],
  ['hour', 3_600_000],
  ['day', 86_400_000]
];

const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

/** « il y a 3 minutes », « hier », « il y a 2 jours », sinon date courte. */
export function formatRelative(iso: string): string {
  const date = new Date(iso);
  const deltaMs = date.getTime() - Date.now();
  const abs = Math.abs(deltaMs);

  // Au-delà de six jours : la date suffit.
  if (abs > 6 * 86_400_000) {
    return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  for (let i = unitsMinutes.length - 1; i >= 0; i--) {
    const [unit, ms] = unitsMinutes[i];
    if (abs >= ms) return rtf.format(Math.round(deltaMs / ms), unit);
  }
  return tr('just now');
}

/** Date sur une largeur presque fixe, pour une colonne : « 14:32 », « lun. », « 19 déc. », « nov. 2025 ». */
export function formatShort(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (now.getTime() - date.getTime() < 6 * 86_400_000) return date.toLocaleDateString(locale, { weekday: 'short' });
  if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return date.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
}

export function formatFullDate(iso: string): string {
  return new Date(iso).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

/** Compte de mots du contenu brut. */
export function countWords(text: string): number {
  // Une puce ou un trait de tableau n'est pas un mot.
  return text.match(/\S*[\p{L}\p{N}]\S*/gu)?.length ?? 0;
}

/** Un fragment d'extrait de recherche : terme trouvé, ou texte de liaison. */
export interface SnippetPart {
  text: string;
  hit: boolean;
}

/**
 * Découpe l'extrait renvoyé par le moteur de recherche (cahier des charges §3.3,
 * ADR-003). Le backend encadre les termes trouvés des caractères de
 * contrôle 2 et 3 ; on en fait des fragments surlignables, sans jamais
 * interpréter le contenu comme du HTML.
 */
export function snippetParts(raw: string, max = 160): SnippetPart[] {
  // Les marqueurs Markdown n'ont pas de sens dans un extrait lu en liste.
  const flat = raw
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/gm, '')
    // L'extrait peut commencer dans le nom du lien et finir dans son adresse.
    .replace(/(?:!?\[([^\]\n]*))?\]\([^)\s]*(?:\)|$)/g, '$1')
    .replace(/!?\[(?=[^[\]\n]*…$)/, '')
    .replace(/\[\[|\]\]|-{3,}|(?<=\|)\s*:?-+:?\s*(?=\|)/g, '')
    .replace(/\|/g, ' ')
    .replace(/\{\{c\d{1,2}::|(?:::[^{}]*)?\}\}/g, '')
    .replace(/\s::\s/g, ' ')
    .replace(/[#`>*]+|==/g, '').replace(/\s+/g, ' ').trim();
  const parts: SnippetPart[] = [];
  const re = /\x02([^\x03]*)\x03/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(flat)) !== null) {
    if (match.index > last) parts.push({ text: flat.slice(last, match.index), hit: false });
    parts.push({ text: match[1], hit: true });
    last = match.index + match[0].length;
  }
  if (last < flat.length) parts.push({ text: flat.slice(last), hit: false });

  // Couper après le découpage : avant, un marqueur resterait seul et s'afficherait.
  let left = max;
  const end = parts.findIndex((p) => (left -= p.text.length) < 0);
  if (end < 0) return parts;
  const cut = parts[end];
  return [...parts.slice(0, end), { ...cut, text: `${cut.text.slice(0, left).trimEnd()}…` }];
}

/** Une ligne sans ses symboles, telle que l'éditeur la montre. */
export function bare(line: string): string {
  const gap = questionBreak(line);
  if (gap) return `${bare(line.slice(0, gap[0]))} ${bare(line.slice(gap[1]))}`;
  let out = '';
  let at = 0;
  for (const [from, to] of hiddenRanges(parseInline(line))) {
    out += line.slice(at, from);
    at = to;
  }
  return out + line.slice(at);
}

/** Extrait de texte brut pour la liste des notes (Zone B, cahier des charges §4.2). */
export function excerpt(content: string, max = 90): string {
  // Le début suffit : inutile de lire toute la note pour deux lignes de liste.
  const lines = content.slice(0, max * 20).split('\n');
  const blocks = readBlocks(lines);
  const text = (titles: boolean): string =>
    blocks
      .map((b, i) => {
        if (b.kind === 'table') return /^[\s|:-]+$/.test(lines[i]) ? '' : splitCells(lines[i]).map(bare).join(' ');
        return isProse(b) && (titles || b.kind !== 'heading') ? bare(lines[i].slice(b.prefix)) : '';
      })
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  // Un intertitre collé au texte se lit mal ; seul, il vaut mieux que rien.
  const flat = text(false) || text(true);
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max).trimEnd()}…`;
}

/** « dans 3 heures », « demain » : délai jusqu'à une échéance à venir. */
export function formatUntil(iso: string): string {
  const date = new Date(iso);
  const delta = date.getTime() - Date.now();
  if (!iso || Number.isNaN(delta)) return '';
  if (delta < 60_000) return tr('in a moment');
  for (let i = unitsMinutes.length - 1; i >= 0; i--) {
    const [unit, ms] = unitsMinutes[i];
    if (delta >= ms) return rtf.format(Math.round(delta / ms), unit);
  }
  return tr('in a moment');
}
