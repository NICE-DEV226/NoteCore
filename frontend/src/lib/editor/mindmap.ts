/**
 * La carte d'une note : son titre, ses intertitres, puis ses listes. Les
 * paragraphes, tableaux et blocs de code n'ont pas de place dans un schéma.
 */
import { readBlocks } from './live/blocks.ts';
import { bare } from '../utils/format.ts';

export interface Branch {
  text: string;
  /** Case à cocher ; `null` sans case. */
  done: boolean | null;
  children: Branch[];
}

export function readMap(content: string, title: string): Branch {
  const root: Branch = { text: title, done: null, children: [] };
  const lines = content.split(/\r\n|\r|\n/);
  const open = [{ rank: 0, branch: root }];
  for (const [i, b] of readBlocks(lines).entries()) {
    if (b.kind !== 'heading' && b.kind !== 'item') continue;
    const text = bare(lines[i].slice(b.prefix)).trim();
    // Le titre répété en tête de note ferait une deuxième racine.
    if (!text || (b.kind === 'heading' && text === title)) continue;
    // Une puce est toujours sous l'intertitre qui la précède.
    const rank = b.kind === 'heading' ? b.level : 10 + b.level;
    while (open[open.length - 1].rank >= rank) open.pop();
    const branch: Branch = { text, done: b.done, children: [] };
    open[open.length - 1].branch.children.push(branch);
    open.push({ rank, branch });
  }
  return root;
}

export interface Node {
  lines: string[];
  text: string;
  done: boolean | null;
  depth: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Edge {
  from: Node;
  to: Node;
}

export interface Drawing {
  nodes: Node[];
  edges: Edge[];
  w: number;
  h: number;
}

export const LINE = 17;
export const PAD_X = 12;
export const PAD_Y = 7;
/** Entre deux colonnes : la place des traits. */
export const GAP_X = 48;
const GAP_Y = 10;
/** Largeur d'une lettre, un peu large : rien n'est mesuré dans la page. */
const CHAR = 7.2;
const PER_LINE = 30;
const MAX_LINES = 3;

export function wrap(text: string): string[] {
  const out: string[] = [];
  let line = '';
  // Espaces ordinaires seulement : « mot : » garde son espace insécable.
  for (let word of text.split(/[ \t]+/)) {
    if (line && line.length + 1 + word.length > PER_LINE) {
      out.push(line);
      line = '';
    }
    for (; word.length > PER_LINE; word = word.slice(PER_LINE)) out.push(word.slice(0, PER_LINE));
    line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  if (out.length <= MAX_LINES) return out;
  return [...out.slice(0, MAX_LINES - 1), `${out[MAX_LINES - 1].slice(0, PER_LINE - 1)}…`];
}

/** Une colonne par niveau ; chaque branche est au milieu de ses enfants. */
export function drawMap(root: Branch): Drawing {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const columns: number[] = [];
  let bottom = 0;

  const place = (branch: Branch, depth: number): Node => {
    const label = branch.done === null ? branch.text : `${branch.done ? '☑' : '☐'} ${branch.text}`;
    const lines = wrap(label);
    const w = Math.round(Math.max(...lines.map((l) => l.length)) * CHAR) + PAD_X * 2;
    const node: Node = { lines, text: branch.text, done: branch.done, depth, x: 0, y: 0, w, h: lines.length * LINE + PAD_Y * 2 };
    columns[depth] = Math.max(columns[depth] ?? 0, w);
    nodes.push(node);
    const top = bottom;
    const start = nodes.length;
    const children = branch.children.map((c) => place(c, depth + 1));
    if (children.length === 0) {
      node.y = top;
      bottom = top + node.h + GAP_Y;
      return node;
    }
    const last = children[children.length - 1];
    node.y = (children[0].y + last.y + last.h) / 2 - node.h / 2;
    if (node.y < top) {
      // Plus haute que ses enfants : ils descendent d'autant.
      const shift = top - node.y;
      for (const n of nodes.slice(start)) n.y += shift;
      node.y = top;
      bottom += shift;
    }
    bottom = Math.max(bottom, node.y + node.h + GAP_Y);
    edges.push(...children.map((to) => ({ from: node, to })));
    return node;
  };
  place(root, 0);

  const left: number[] = [0];
  columns.forEach((w, i) => (left[i + 1] = left[i] + w + GAP_X));
  for (const n of nodes) n.x = left[n.depth];
  return { nodes, edges, w: left[columns.length] - GAP_X, h: bottom - GAP_Y };
}
