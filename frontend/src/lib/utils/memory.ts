/**
 * Les carrés de mémoire : une carte de révision est un carré, sa taille est la
 * probabilité de s'en souvenir. La courbe d'oubli vient du moteur
 * (`review.Memory`, Go) ; ici on l'évalue à une date et on la dessine.
 */
import type { MemoryCard, MemoryMap } from '../api/types';

export const DAY = 86_400_000;

/** Probabilité de se souvenir d'une carte à la date `at` ; null si elle n'a jamais été apprise. */
export function recall(map: Pick<MemoryMap, 'decay' | 'factor'>, card: MemoryCard, at: number): number | null {
  if (!card.seen || card.stability <= 0) return null;
  const days = Math.max(0, (at - Date.parse(card.seen)) / DAY);
  return Math.pow(1 + (map.factor * days) / card.stability, map.decay);
}

export interface Outlook {
  learned: number;
  fresh: number;
  /** Probabilité moyenne sur les cartes apprises, de 0 à 1. */
  average: number;
}

export function outlook(values: Array<number | null>): Outlook {
  const known = values.filter((v): v is number => v !== null);
  return {
    learned: known.length,
    fresh: values.length - known.length,
    average: known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0
  };
}

/**
 * Côté du carré, en fraction de sa case. L'échelle part de 50 % : en dessous,
 * une carte est de toute façon à réapprendre, et l'écart utile se joue au-dessus.
 */
export function side(value: number): number {
  const v = Math.min(1, Math.max(0, (value - 0.5) / 0.5));
  return 0.25 + 0.75 * Math.pow(v, 1.3);
}

export interface Grid {
  cols: number;
  cell: number;
  /** Nombre de cartes représentées par un carré (1 tant que tout tient). */
  per: number;
}

const MAX_CELL = 22;
const MIN_CELL = 7;

/** Les plus grandes cases qui laissent tenir `count` carrés dans la surface. */
export function fitGrid(count: number, width: number, height: number): Grid {
  for (let cell = MAX_CELL; cell >= MIN_CELL; cell--) {
    const cols = Math.floor(width / cell);
    if (cols > 0 && cols * Math.floor(height / cell) >= count) return { cols, cell, per: 1 };
  }
  const cols = Math.max(1, Math.floor(width / MIN_CELL));
  const room = cols * Math.max(1, Math.floor(height / MIN_CELL));
  return { cols, cell: MIN_CELL, per: Math.max(1, Math.ceil(count / room)) };
}

/** Regroupe les cartes quand il y en a plus que de place : moyenne des cartes apprises du groupe. */
export function group(values: Array<number | null>, per: number): Array<number | null> {
  if (per <= 1) return values;
  const out: Array<number | null> = [];
  for (let i = 0; i < values.length; i += per) {
    const o = outlook(values.slice(i, i + per));
    out.push(o.learned ? o.average : null);
  }
  return out;
}

const n = (x: number): string => String(Math.round(x * 100) / 100);

function squareAt(cx: number, cy: number, s: number): string {
  const r = s * 0.24;
  const edge = s - 2 * r;
  const arc = (dx: number, dy: number): string => `a${n(r)} ${n(r)} 0 0 1 ${n(dx)} ${n(dy)}`;
  return (
    `M${n(cx - s / 2 + r)} ${n(cy - s / 2)}h${n(edge)}${arc(r, r)}v${n(edge)}${arc(-r, r)}` +
    `h${n(-edge)}${arc(-r, -r)}v${n(-edge)}${arc(r, -r)}z`
  );
}

/** Deux tracés seulement, quel que soit le nombre de cartes : le curseur du temps reste fluide. */
export function drawSquares(values: Array<number | null>, grid: Grid): { known: string; fresh: string } {
  let known = '';
  let fresh = '';
  const inner = grid.cell * 0.8;
  values.forEach((v, i) => {
    const cx = ((i % grid.cols) + 0.5) * grid.cell;
    const cy = (Math.floor(i / grid.cols) + 0.5) * grid.cell;
    if (v === null) fresh += squareAt(cx, cy, inner - 1);
    else known += squareAt(cx, cy, inner * side(v));
  });
  return { known, fresh };
}

/** Pas du curseur du temps, en jours : fins au début, plus larges ensuite. */
export const HORIZONS: readonly number[] = [
  ...Array.from({ length: 15 }, (_, i) => i),
  ...Array.from({ length: 8 }, (_, i) => 16 + 2 * i),
  ...Array.from({ length: 6 }, (_, i) => 40 + 10 * i)
];
