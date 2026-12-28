/**
 * Les carrés de mémoire : courbe d'oubli, place des carrés, pas du curseur.
 * Que la courbe soit celle de FSRS est vérifié côté Go (TestCarteDeMemoire).
 */
import { DAY, HORIZONS, drawSquares, fitGrid, group, outlook, recall, side } from '../src/lib/utils/memory.ts';

let failed = 0;
const check = (name: string, ok: boolean): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
};
const near = (a: number | null, b: number): boolean => a !== null && Math.abs(a - b) < 1e-9;

const curve = { decay: -0.1542, factor: Math.pow(0.9, 1 / -0.1542) - 1 };
const seen = '2026-01-10T08:00:00Z';
const t0 = Date.parse(seen);
const card = { noteId: 'n', folderId: 'f', stability: 12, seen };

check('juste après la réponse : certitude', near(recall(curve, card, t0), 1));
check('après une stabilité : 90 %, par définition', near(recall(curve, card, t0 + 12 * DAY), 0.9));
check('horloge reculée : jamais plus de 100 %', near(recall(curve, card, t0 - 5 * DAY), 1));
check('carte jamais apprise : pas de probabilité', recall(curve, { ...card, stability: 0, seen: '' }, t0) === null);

const mixed = outlook([1, 0.5, null]);
check('la moyenne ignore les cartes jamais apprises', near(mixed.average, 0.75) && mixed.learned === 2 && mixed.fresh === 1);
check('aucune carte apprise : 0, pas NaN', outlook([null]).average === 0 && outlook([]).average === 0);

check('le carré grandit avec la mémoire', side(1) === 1 && side(0.9) > side(0.8) && side(0.5) === 0.25 && side(0) === 0.25);

for (const [count, w, h] of [[1, 100, 60], [35, 100, 60], [140, 100, 60], [5000, 100, 60], [12, 180, 15], [3, 5, 5]]) {
  const g = fitGrid(count, w, h);
  const drawn = Math.ceil(count / g.per);
  const room = g.cols * Math.max(1, Math.floor(h / g.cell));
  check(`${count} cartes dans ${w} × ${h} : tout tient`, drawn <= room && g.per >= 1);
}
check('un regroupement garde toutes les cartes', group(Array(5000).fill(0.8), 60).length === Math.ceil(5000 / 60));
check('un groupe sans carte apprise reste vide', group([null, null, 0.8, null], 2).join() === ',0.8');

const paths = drawSquares([1, null, 0.6], { cols: 2, cell: 10, per: 1 });
check('un tracé par carré, les vides à part', paths.known.split('M').length === 3 && paths.fresh.split('M').length === 2);
check('aucun nombre invalide dans les tracés', !/NaN|Infinity|undefined/.test(paths.known + paths.fresh));

check(
  'le curseur avance toujours et atteint ses repères',
  HORIZONS.every((d, i) => i === 0 || d > HORIZONS[i - 1]) && [0, 14, 30, 90].every((d) => HORIZONS.includes(d))
);
if (failed > 0) process.exit(1);
