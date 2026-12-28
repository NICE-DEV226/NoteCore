/** Un tableau Markdown, lu et réécrit cellule par cellule. */
import { splitCells } from '../markdown.ts';

/** Écrit une ligne de tableau ; « | » et les sauts de ligne n'y ont pas leur place. */
export const writeRow = (cells: string[]): string => `| ${cells.map((c) => c.replace(/\s*\n\s*/g, ' ').trim().replaceAll('|', '\\|')).join(' | ')} |`;

export interface Table {
  /** En-tête, puis lignes ; toutes de la même largeur. */
  rows: string[][];
  align: string[];
}

export function readTable(lines: string[]): Table {
  const align = splitCells(lines[1] ?? '');
  const fit = (cells: string[]): string[] => align.map((_, i) => cells[i] ?? '');
  return { rows: [lines[0], ...lines.slice(2)].map((l) => fit(splitCells(l))), align };
}

export const writeTable = (t: Table): string => [writeRow(t.rows[0]), `| ${t.align.join(' | ')} |`, ...t.rows.slice(1).map(writeRow)].join('\n');

/** Ligne du texte où se trouve la rangée `row` (la deuxième est celle des traits). */
export const lineOfRow = (row: number): number => (row === 0 ? 0 : row + 1);

export function addRow(t: Table, after: number): Table {
  const rows = [...t.rows];
  rows.splice(after + 1, 0, t.align.map(() => ''));
  return { ...t, rows };
}
export function addColumn(t: Table, after: number): Table {
  const put = (cells: string[], cell: string): string[] => [...cells.slice(0, after + 1), cell, ...cells.slice(after + 1)];
  return { rows: t.rows.map((r) => put(r, '')), align: put(t.align, '---') };
}
/** `null` : il ne resterait rien, le tableau s'en va. */
export function dropRow(t: Table, row: number): Table | null {
  const rows = t.rows.filter((_, i) => i !== row);
  return rows.length ? { ...t, rows } : null;
}
export function dropColumn(t: Table, col: number): Table | null {
  const without = (cells: string[]): string[] => cells.filter((_, i) => i !== col);
  return t.align.length > 1 ? { rows: t.rows.map(without), align: without(t.align) } : null;
}
