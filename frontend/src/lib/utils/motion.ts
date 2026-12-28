/**
 * Passages d'une vue à l'autre (docs/design.md, « Mouvement »). On anime
 * seulement ce qui explique d'où vient la vue suivante, et seulement après un
 * geste de la souris : au clavier, la réponse est immédiate.
 */
const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Durée d'une animation pilotée en JavaScript, nulle si l'utilisateur préfère moins de mouvement. */
export const duration = (ms: number): number => (calm() ? 0 : ms);
