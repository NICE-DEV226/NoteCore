/**
 * Lecture d'une ligne de Markdown pour l'éditeur : où sont les symboles, où
 * est le texte. Mêmes expressions et même ordre que l'aperçu (markdown.ts),
 * mais les positions sont conservées pour pouvoir masquer sans rien changer.
 */
import { CLOZE_RE, CODE_RE, EM_RE, IMAGE_RE, LINK_RE, MARK_RE, STRONG_RE, WIKI_RE } from '../markdown.ts';

export type SpanType = 'strong' | 'em' | 'mark' | 'code' | 'cloze' | 'link' | 'wiki' | 'image' | 'math';

/**
 * Un passage mis en forme. Symboles : [from, openTo) et [closeFrom, to) ;
 * texte : [openTo, closeFrom). Une image ou une formule est d'un seul tenant :
 * son texte est vide et tout est symbole.
 */
export interface Span {
  type: SpanType;
  from: number;
  openTo: number;
  closeFrom: number;
  to: number;
  /** Adresse d'un lien ou d'une image, note visée, indice d'un trou, formule. */
  data: string;
}

const MATH_RE = /\$\$(.+?)\$\$|\$([^$]+?)\$/g;
const HOLE = '\u0000';

export const isAtom = (s: Span): boolean => s.type === 'image' || s.type === 'math';

/** Ces mises en forme ne tiennent pas si leur texte commence ou finit par un blanc. */
export const isStrict = (type: SpanType): boolean => type === 'strong' || type === 'em' || type === 'mark';

export function parseInline(line: string, math = false): Span[] {
  const spans: Span[] = [];
  let text = line.replaceAll(HOLE, ' ');
  const hide = (from: number, to: number): void => {
    text = text.slice(0, from) + HOLE.repeat(to - from) + text.slice(to);
  };
  /** Relève toutes les occurrences, puis masque : comme `replace`, qui ne voit pas ses propres effets. */
  const each = (re: RegExp, read: (m: RegExpMatchArray, at: number) => Span, whole = false): void => {
    const found = [...text.matchAll(re)].map((m) => read(m, m.index ?? 0));
    for (const s of found) {
      if (whole) hide(s.from, s.to);
      else {
        hide(s.from, s.openTo);
        hide(s.closeFrom, s.to);
      }
    }
    spans.push(...found);
  };
  const paired = (type: SpanType, from: number, open: number, body: number, close: number, data = ''): Span => ({
    type,
    from,
    openTo: from + open,
    closeFrom: from + open + body,
    to: from + open + body + close,
    data
  });
  const atom = (type: SpanType, from: number, length: number, data: string): Span => ({
    type,
    from,
    openTo: from + length,
    closeFrom: from + length,
    to: from + length,
    data
  });

  if (math) each(MATH_RE, (m, at) => atom('math', at, m[0].length, m[0]), true);
  each(CODE_RE, (m, at) => paired('code', at, 1, m[1].length, 1), true);
  each(CLOZE_RE, (m, at) => {
    const open = m[1].length + 5;
    return paired('cloze', at, open, m[2].length, m[0].length - open - m[2].length, m[3] ?? '');
  });
  // Dans le texte d'origine : le masque a pu effacer un code dans la légende.
  each(IMAGE_RE, (m, at) => atom('image', at, m[0].length, line.slice(at, at + m[0].length)), true);
  each(LINK_RE, (m, at) => paired('link', at, 1, m[1].length, m[0].length - 1 - m[1].length, m[2].trim()));
  each(WIKI_RE, (m, at) => {
    const target = m[1].length;
    if (m[2]?.trim()) return paired('wiki', at, target + 3, m[2].length, 2, m[1].trim());
    return paired('wiki', at, 2, target, m[0].length - 2 - target, m[1].trim());
  });
  each(STRONG_RE, (m, at) => paired('strong', at, 2, m[1].length, 2));
  each(MARK_RE, (m, at) => paired('mark', at, 2, m[1].length, 2));
  each(EM_RE, (m, at) => paired('em', at + m[1].length, 1, m[2].length, 1));

  return spans.sort((a, b) => a.from - b.from || b.to - a.to);
}

/** Les morceaux de ligne à ne pas montrer, dans l'ordre et sans chevauchement. */
export function hiddenRanges(spans: Span[]): [number, number][] {
  return spans
    .flatMap((s): [number, number][] =>
      isAtom(s)
        ? [[s.from, s.to]]
        : [
            [s.from, s.openTo],
            [s.closeFrom, s.to]
          ]
    )
    .sort((a, b) => a[0] - b[0]);
}
