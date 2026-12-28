/**
 * Une longue liste ne dessine que ce qui se voit. Chaque ligne annonce sa
 * hauteur ; on en déduit sa place, et lesquelles tombent dans la fenêtre.
 */

/** Position de chaque ligne, puis la hauteur totale en dernier. */
export function offsets(heights: number[]): number[] {
  const out = [0];
  for (const h of heights) out.push(out[out.length - 1] + h);
  return out;
}

/** Dernière ligne qui commence avant `y`. */
function rowAt(tops: number[], y: number): number {
  let low = 0;
  let high = tops.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (tops[mid] <= y) low = mid;
    else high = mid - 1;
  }
  return Math.max(0, low);
}

/** Lignes à dessiner, `[première, dernière[` : les visibles et quelques voisines. */
export function visible(tops: number[], scroll: number, height: number, around = 6): [number, number] {
  const count = tops.length - 1;
  return [Math.max(0, rowAt(tops, scroll) - around), Math.min(count, rowAt(tops, scroll + height) + 1 + around)];
}

/** Défilement le plus court qui montre la ligne `i` en entier. */
export function reveal(tops: number[], i: number, scroll: number, height: number): number {
  if (tops[i] < scroll) return tops[i];
  return Math.max(scroll, tops[i + 1] - height);
}
