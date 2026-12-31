/**
 * Comportement commun à toute boîte modale, en `{@attach modal(...)}` :
 * le focus y entre, Tab n'en sort pas, Échap ferme, et le focus revient à
 * l'élément de départ. Quand deux boîtes se superposent, seule la dernière
 * ouverte répond au clavier.
 *
 * Une touche est écoutée en remontée : un menu ou une liste ouverts dans la
 * boîte peuvent garder leur Échap avec `stopPropagation`.
 */
const stack: HTMLElement[] = [];

const FOCUSABLE = 'a[href], button, input, select, textarea, summary, audio, video, [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.matches(':disabled, [hidden], [hidden] *') && el.offsetParent !== null
  );
}

export function modal(
  onclose: () => void,
  /** Touches propres à la boîte (flèches, zoom…), après Échap et Tab. */
  onkey?: (event: KeyboardEvent) => void
): (node: HTMLElement) => () => void {
  return (node) => {
    const restoreTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    stack.push(node);
    // WebKit écrit là où est la sélection, même sans le focus : laissée dans la
    // note, ce qui se tape dans la boîte s'ajouterait à la note cachée derrière.
    window.getSelection()?.removeAllRanges();
    (node.querySelector<HTMLElement>('[data-autofocus]') ?? node).focus();

    function onKeydown(event: KeyboardEvent): void {
      if (stack[stack.length - 1] !== node) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        // La fenêtre principale a son propre Échap : il ne la concerne pas.
        event.stopPropagation();
        onclose();
        return;
      }
      if (event.key === 'Tab') {
        const items = focusables(node);
        const active = document.activeElement;
        const edge = event.shiftKey ? items[0] : items[items.length - 1];
        if (items.length === 0 || active === edge || active === node || !node.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? items[items.length - 1] : items[0])?.focus();
        }
        return;
      }
      onkey?.(event);
    }

    document.addEventListener('keydown', onKeydown);
    return () => {
      document.removeEventListener('keydown', onKeydown);
      stack.splice(stack.indexOf(node), 1);
      restoreTo?.focus();
    };
  };
}
