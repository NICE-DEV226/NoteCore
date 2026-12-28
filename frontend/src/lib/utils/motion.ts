/** Durée d'une animation pilotée en JavaScript, nulle si l'utilisateur préfère moins de mouvement. */
export const duration = (ms: number): number => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms);
