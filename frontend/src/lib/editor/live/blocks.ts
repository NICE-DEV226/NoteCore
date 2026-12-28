/**
 * Lecture des lignes d'une note pour l'éditeur : titre, puce, citation, bloc
 * de code… et surtout où commence le texte, une fois les symboles de début de
 * ligne passés. Mêmes règles que l'aperçu (markdown.ts).
 */
import { FENCE_RE, HEADING_RE, HR_RE, isTableStart, ITEM_RE } from '../markdown.ts';

export type BlockKind = 'text' | 'heading' | 'item' | 'hr' | 'fence' | 'code' | 'fence-end' | 'table' | 'math';

export interface Block {
  kind: BlockKind;
  /** Nombre de caractères de début de ligne qui ne sont pas du texte. */
  prefix: number;
  /** Profondeur de citation. */
  quote: number;
  /** Titre : 1 à 6. Puce : retrait en colonnes. */
  level: number;
  /** Puce telle qu'écrite : « - », « 3. »… Langage d'un bloc de code. */
  marker: string;
  /** Case à cocher ; `null` si la ligne n'en porte pas. */
  done: boolean | null;
  /** Première et dernière ligne (à partir de 0) d'un bloc de plusieurs lignes. */
  start: number;
  end: number;
}

const block = (i: number, over: Partial<Block> = {}): Block => ({
  kind: 'text',
  prefix: 0,
  quote: 0,
  level: 0,
  marker: '',
  done: null,
  start: i,
  end: i,
  ...over
});

/** Une ligne qui ne dépend pas de ses voisines. */
export function readLine(line: string, i = 0): Block {
  const quoted = /^>\s?/.exec(line);
  if (quoted) {
    const inner = readLine(line.slice(quoted[0].length), i);
    return { ...inner, prefix: inner.prefix + quoted[0].length, quote: inner.quote + 1 };
  }
  const heading = HEADING_RE.exec(line);
  if (heading) return block(i, { kind: 'heading', level: heading[1].length, prefix: line.length - heading[2].length });
  if (HR_RE.test(line)) return block(i, { kind: 'hr', prefix: line.length });
  const item = ITEM_RE.exec(line);
  if (item) {
    const task = /^\[([ xX])\]\s+/.exec(item[3]);
    return block(i, {
      kind: 'item',
      level: item[1].replace(/\t/g, '    ').length,
      marker: item[2],
      done: task ? task[1] !== ' ' : null,
      prefix: line.length - item[3].length + (task ? task[0].length : 0)
    });
  }
  return block(i);
}

export function readBlocks(lines: string[], math = false): Block[] {
  const out: Block[] = [];
  let i = 0;
  const group = (kind: BlockKind, end: number, marker = ''): void => {
    const start = i;
    for (; i <= end; i++) out.push(block(i, { kind, start, end, marker }));
  };

  while (i < lines.length) {
    const line = lines[i];
    const fence = FENCE_RE.exec(line);
    if (fence) {
      const start = i;
      let end = i + 1;
      while (end < lines.length && !FENCE_RE.test(lines[end])) end++;
      const closed = end < lines.length;
      const last = closed ? end : lines.length - 1;
      for (; i <= last; i++) {
        const kind = i === start ? 'fence' : closed && i === last ? 'fence-end' : 'code';
        out.push(block(i, { kind, start, end: last, marker: fence[1], prefix: kind === 'code' ? 0 : lines[i].length }));
      }
      continue;
    }
    if (math && line.trim().startsWith('$$')) {
      let end = i;
      const rest = line.trim().slice(2);
      if (!rest.includes('$$')) {
        end = i + 1;
        while (end < lines.length && !lines[end].includes('$$')) end++;
      }
      if (end < lines.length && lines[end].trimEnd().endsWith('$$')) {
        group('math', end);
        continue;
      }
    }
    const alone = readLine(line, i);
    if (alone.kind === 'text' && !alone.quote && isTableStart(line, lines[i + 1])) {
      let end = i + 1;
      while (end + 1 < lines.length && lines[end + 1].trim() !== '' && lines[end + 1].includes('|')) end++;
      group('table', end);
      continue;
    }
    out.push(alone);
    i++;
  }
  return out;
}

/** Cette ligne contient-elle du texte mis en forme, ou du texte à laisser tel quel ? */
export const isProse = (b: Block): boolean => b.kind === 'text' || b.kind === 'heading' || b.kind === 'item';
