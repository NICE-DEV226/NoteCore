/**
 * Passages d'une vue à l'autre (docs/design.md, « Mouvement »). On anime
 * seulement ce qui explique d'où vient la vue suivante, et seulement après un
 * geste de la souris : au clavier, la réponse est immédiate.
 */
import { flushSync } from 'svelte';

const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Durée d'une animation pilotée en JavaScript, nulle si l'utilisateur préfère moins de mouvement. */
export const duration = (ms: number): number => (calm() ? 0 : ms);

/**
 * `from` devient l'élément qui porte `view-transition-name: notebook` après
 * `update`. Sans View Transitions, la vue change simplement d'un coup.
 */
export function morph(event: MouseEvent, update: () => void): void {
  const from = event.currentTarget as HTMLElement;
  // detail vaut 0 quand le clic vient du clavier.
  if (event.detail === 0 || calm() || typeof document.startViewTransition !== 'function') {
    update();
    return;
  }
  from.style.viewTransitionName = 'notebook';
  document.startViewTransition(() => {
    from.style.viewTransitionName = '';
    flushSync(update);
  });
}
