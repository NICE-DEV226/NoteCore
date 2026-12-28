/** Les cases à cocher d'une note, lues dans son texte. */
import { readBlocks } from '../editor/live/blocks.ts';
import { bare } from './format.ts';

export interface Task {
  /** Ligne dans la note, à partir de 0. */
  line: number;
  /** Où commence son texte dans la note. */
  at: number;
  text: string;
  done: boolean;
  /** Sous-tâche : nombre de retraits. */
  depth: number;
}

export function readTasks(content: string): Task[] {
  // La plupart des notes n'en ont pas : inutile de les lire ligne à ligne.
  if (!/\[[ xX]\]/.test(content)) return [];
  const lines = content.split('\n');
  const out: Task[] = [];
  let start = 0;
  for (const [i, b] of readBlocks(lines).entries()) {
    const text = b.done === null ? '' : bare(lines[i].slice(b.prefix)).trim();
    if (text) out.push({ line: i, at: start + b.prefix, text, done: b.done === true, depth: Math.min(4, Math.floor(b.level / 2)) });
    start += lines[i].length + 1;
  }
  return out;
}

/** Coche ou décoche la tâche d'une ligne ; `null` si ce n'est plus une tâche. */
export function toggleTask(content: string, line: number): string | null {
  const lines = content.split('\n');
  const block = readBlocks(lines)[line];
  if (!block || block.done === null) return null;
  lines[line] = lines[line].replace(/\[[ xX]\]/, block.done ? '[ ]' : '[x]');
  return lines.join('\n');
}

/** La n-ième case de la note, dans l'ordre où l'aperçu les affiche. */
export function toggleNthTask(content: string, index: number): string | null {
  const task = readBlocks(content.split('\n')).filter((b) => b.done !== null)[index];
  return task ? toggleTask(content, task.start) : null;
}
