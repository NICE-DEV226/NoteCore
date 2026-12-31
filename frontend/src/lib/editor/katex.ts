import type katex from 'katex';

/** Le moteur de formules et ses polices sont lourds : chargés au premier besoin. */
export const loadKatex = (): Promise<typeof katex> =>
  Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([m]) => m.default ?? m);
