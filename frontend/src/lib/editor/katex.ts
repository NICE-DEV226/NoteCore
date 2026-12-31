import type { FormulaEngine } from './markdown';

/** Le moteur de formules et ses polices sont lourds : chargés au premier besoin. */
export const loadKatex = (): Promise<FormulaEngine> =>
  Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([m]) => m.default ?? m);
