/** The mind map: what it keeps from the note, and where it draws it. */
import { drawMap, readMap, wrap, type Branch } from '../src/lib/editor/mindmap.ts';

let failed = 0;
const check = (ok: boolean, label: string): void => {
  if (ok) return;
  failed += 1;
  console.error(`✗ ${label}`);
};
const show = (b: Branch): string => b.text + (b.children.length ? `(${b.children.map(show).join(' ')})` : '');
const map = (text: string, title = 'N'): string => show(readMap(text, title));

check(map('- a\n  - b\n    - c\n- d') === 'N(a(b(c)) d)', 'bullets nest by indent');
check(map('* a\r\n\t+ b\r\n1. c') === 'N(a(b) c)', 'other bullets, tabs, numbers, Windows line ends');
check(map('# A\n- a\n## B\n- b\n# C') === 'N(A(a B(b)) C)', 'headings hold the lists under them');
check(map('# N\n## B\n- b') === 'N(B(b))', 'the title of the note is not repeated');
check(map('intro\n\n| a | b |\n|---|---|\n| c | d |\n\n```\n- no\n```\n- yes') === 'N(yes)', 'no paragraph, table or code');
check(map('- **a** [b](https://x.y) `c`') === 'N(a b c)', 'no Markdown symbols');
check(map('- [ ] a\n- [x] b') === 'N(a b)' && readMap('- [x] b', 'N').children[0].done === true, 'checkboxes');
check(map('text only') === 'N', 'nothing to draw');

const deep = '# A\n- a\n  - b\n    - c\n      - d\n- e\n# B\n' + '- a long bullet that needs more than one line to be read in full\n'.repeat(6);
const { nodes, edges, w, h } = drawMap(readMap(deep, 'A title that is itself long enough to take more than one line of the map'));
check(nodes.length === 14, `every level is drawn (${nodes.length})`);
check(edges.length === nodes.length - 1, 'every branch has one line to its parent');
check(edges.every((e) => e.from.x + e.from.w < e.to.x), 'a child is to the right of its parent');
const cross = (a: (typeof nodes)[0], b: (typeof nodes)[0]): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
check(!nodes.some((a, i) => nodes.some((b, j) => i < j && cross(a, b))), 'no two boxes overlap');
check(nodes.every((n) => n.y >= 0 && n.x + n.w <= w && n.y + n.h <= h), 'everything is inside the drawing');
const tall = drawMap(readMap('- a\n- b', 'word '.repeat(40)));
check(tall.nodes.every((n) => n.y >= 0 && n.y + n.h <= tall.h), 'a tall parent pushes its children down');
check(!tall.nodes.some((a, i) => tall.nodes.some((b, j) => i < j && cross(a, b))), 'and nothing overlaps');

check(wrap('one two').length === 1 && wrap('x'.repeat(200)).length === 3, 'labels wrap, then stop');
check(!wrap(`${'x'.repeat(29)}\u00a0: b`).includes(':'), 'a colon stays with its word');
check(wrap('x'.repeat(200))[2].endsWith('…'), 'a cut label says so');

if (failed > 0) process.exit(1);
console.log('mind map: ok');
