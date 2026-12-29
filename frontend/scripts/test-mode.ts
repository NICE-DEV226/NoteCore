/** The mode of the editor: what is kept from one note to the next. */
import { get } from 'svelte/store';

const stored = new Map<string, string>([['notecore.editorMode', 'brainstorm']]);
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) }
});
const { editorMode, modeForNote } = await import('../src/lib/stores/ui.ts');

let failed = 0;
const check = (got: string | undefined, want: string, label: string): void => {
  if (got === want) return;
  failed += 1;
  console.error(`✗ ${label}: ${got}, expected ${want}`);
};
const open = (from: 'edit' | 'split' | 'preview' | 'mindmap', fresh: boolean): string => {
  editorMode.set(from);
  modeForNote(fresh);
  return get(editorMode);
};

check(get(editorMode), 'edit', 'a mode that no longer exists opens as Edit');
check(open('preview', false), 'preview', 'reading goes on in the next note');
check(open('mindmap', false), 'preview', 'the map closes and gives back the mode before it');
check(open('preview', true), 'edit', 'a new note is ready to write');
check(open('split', true), 'split', 'a new note keeps the Markdown view');
check(open('mindmap', true), 'split', 'a new note never opens as a map');
editorMode.set('mindmap');
check(stored.get('notecore.editorMode'), 'split', 'the map is not remembered for the next start');

if (failed > 0) process.exit(1);
console.log('editor mode: ok');
