import { buildTree, checkboxState, parseOutline, taskText, type OutlineTree } from '../src/lib/editor/outline.ts';

let id = 0;
/** « a(b c(d)) » : l'arbre en une ligne. */
const show = (list: OutlineTree[]): string => list.map((t) => t.node.text + (t.children.length ? `(${show(t.children)})` : '')).join(' ');
const tree = (text: string): string => show(buildTree(parseOutline(text, () => ++id)));

const checks: [string, boolean][] = [
  ['les niveaux suivent le décalage', tree('- a\n  - b\n    - c\n- d') === 'a(b(c)) d'],
  ['fins de ligne Windows : aucune ligne perdue', tree('- a\r\n  - b\r\n- c') === 'a(b) c'],
  ['puces *, + et tabulations', tree('* a\n\t+ b') === 'a(b)'],
  ['séparateur Unicode (texte collé) conservé', tree('- a\u2028b') === 'a\u2028b'],
  ['cases à cocher', checkboxState('[ ] a') === 'todo' && checkboxState('[x] a') === 'done' && taskText('[x] a') === 'a']
];

let ok = true;
for (const [name, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
