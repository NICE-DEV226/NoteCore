// Une longue liste ne dessine que ce qui se voit, sans jamais laisser de trou.
import { offsets, reveal, visible } from '../src/lib/utils/rows.ts';

let ok = true;
function check(name: string, got: unknown, want: unknown = true): void {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}${pass ? '' : `\n  reçu    ${JSON.stringify(got)}\n  attendu ${JSON.stringify(want)}`}`);
  if (!pass) ok = false;
}

const tops = offsets([30, 50, 50, 50, 30, 50]);
check('positions', tops, [0, 30, 80, 130, 180, 210, 260]);
check('début de liste', visible(tops, 0, 60, 0), [0, 2]);
check('milieu de liste', visible(tops, 85, 60, 0), [2, 4]);
check('fin de liste', visible(tops, 200, 60, 0), [4, 6]);
check('défilement plus loin que la fin', visible(tops, 900, 60, 0), [5, 6]);
check('liste vide', visible(offsets([]), 0, 600), [0, 0]);
check('montrer une ligne au-dessus', reveal(tops, 1, 100, 60), 30);
check('montrer une ligne en dessous', reveal(tops, 5, 0, 60), 200);
check('ligne déjà visible', reveal(tops, 1, 20, 100), 20);

let whole = true;
const many = offsets(Array.from({ length: 5000 }, (_, i) => (i % 7 ? 56 : 34)));
for (let y = 0; y < many[5000] - 700; y += 397) {
  const [a, b] = visible(many, y, 700, 0);
  whole &&= many[a] <= y && many[b] >= y + 700 && b - a < 20;
}
check('jamais de trou dans la fenêtre', whole);

process.exit(ok ? 0 : 1);
