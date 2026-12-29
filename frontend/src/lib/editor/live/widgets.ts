/** Ce qui se dessine à la place des symboles : puces, cases, traits, images, formules. */
import { Facet, Transaction } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import type katex from 'katex';
import { attachmentId, IMAGE_RE, renderText } from '../markdown.ts';
import { settled } from './core.ts';
import type { Choice } from './suggest.ts';
import { tr } from '../../i18n.ts';

/** Ce que l'éditeur demande au reste de l'application. */
export interface Services {
  /** Adresse affichable d'une image jointe, ou `null` si elle est introuvable. */
  image(id: string): Promise<string | null>;
  katex: typeof katex | null;
  /** Ouvre la note qui porte ce titre. */
  note(title: string): void;
  /** Notes à proposer après « [[ ». */
  suggest(query: string): Choice[];
  undo(): void;
  redo(): void;
}

export const services = Facet.define<Services, Services>({
  combine: (v) => v[0] ?? { image: async () => null, katex: null, note: () => undefined, suggest: () => [], undo: () => undefined, redo: () => undefined }
});

const element = (tag: string, className: string, text = ''): HTMLElement => {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
};

const BULLETS = ['•', '◦', '▪'];

/** Puce ou numéro. */
export class MarkerWidget extends WidgetType {
  readonly marker: string;
  readonly depth: number;
  constructor(marker: string, depth: number) {
    super();
    this.marker = marker;
    this.depth = depth;
  }
  eq(o: MarkerWidget): boolean {
    return o.marker === this.marker && o.depth === this.depth;
  }
  toDOM(): HTMLElement {
    const numbered = /^\d/.test(this.marker);
    return element('span', numbered ? 'cm-marker cm-number' : 'cm-marker', numbered ? this.marker : BULLETS[this.depth % BULLETS.length]);
  }
  ignoreEvent(): boolean {
    return false;
  }
}

/** Case à cocher : un clic modifie `[ ]` dans le texte. */
export class TaskWidget extends WidgetType {
  readonly done: boolean;
  constructor(done: boolean) {
    super();
    this.done = done;
  }
  eq(o: TaskWidget): boolean {
    return o.done === this.done;
  }
  toDOM(view: EditorView): HTMLElement {
    const el = element('span', 'cm-marker');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = this.done;
    box.tabIndex = -1;
    box.setAttribute('aria-label', this.done ? tr('Completed') : tr('To do'));
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      e.preventDefault();
      const line = view.state.doc.lineAt(view.posAtDOM(el));
      const at = line.from + line.text.search(/\[[ xX]\]/) + 1;
      view.dispatch({
        changes: { from: at, to: at + 1, insert: this.done ? ' ' : 'x' },
        annotations: [settled.of(true), Transaction.userEvent.of('input.format')]
      });
    });
    el.append(box);
    return el;
  }
}

export class RuleWidget extends WidgetType {
  eq(): boolean {
    return true;
  }
  toDOM(): HTMLElement {
    return element('span', 'cm-rule');
  }
  ignoreEvent(): boolean {
    return false;
  }
}

/** Entre la question et sa réponse : la réponse passe à la ligne. */
export class GapWidget extends WidgetType {
  readonly empty: boolean;
  constructor(empty: boolean) {
    super();
    this.empty = empty;
  }
  eq(o: GapWidget): boolean {
    return o.empty === this.empty;
  }
  toDOM(): HTMLElement {
    const el = element('span', 'cm-gap');
    el.append(element('span', 'cm-gap-label', this.empty ? tr('Answer…') : tr('Answer')));
    return el;
  }
  ignoreEvent(): boolean {
    return false;
  }
}

/** Image jointe, ou bouton pour charger une image d'Internet (jamais d'office). */
export class ImageWidget extends WidgetType {
  readonly source: string;
  constructor(source: string) {
    super();
    this.source = source;
  }
  eq(o: ImageWidget): boolean {
    return o.source === this.source;
  }
  toDOM(view: EditorView): HTMLElement {
    const el = element('span', 'cm-image');
    // Balisage produit et échappé par notre moteur, comme dans l'aperçu.
    el.innerHTML = renderText(this.source);
    const id = attachmentId([...this.source.matchAll(IMAGE_RE)][0]?.[2] ?? '');
    const img = el.querySelector('img');
    if (id && img) {
      void view.state
        .facet(services)
        .image(id)
        .then((url) => {
          if (url) img.src = url;
          else img.replaceWith(element('span', 'cm-missing', img.alt ? tr('Image not found: {name}', { name: img.alt }) : tr('Image not found')));
        });
    }
    img?.addEventListener('load', () => view.requestMeasure());
    return el;
  }
}

export class MathWidget extends WidgetType {
  readonly source: string;
  readonly block: boolean;
  readonly engine: typeof katex;
  constructor(source: string, block: boolean, engine: typeof katex) {
    super();
    this.source = source;
    this.block = block;
    this.engine = engine;
  }
  eq(o: MathWidget): boolean {
    return o.source === this.source && o.block === this.block;
  }
  toDOM(view: EditorView): HTMLElement {
    const el = element(this.block ? 'div' : 'span', this.block ? 'cm-math cm-math-block' : 'cm-math');
    const display = this.source.trimStart().startsWith('$$');
    this.engine.render(this.source.trim().replace(/^\$\$?|\$\$?$/g, '').trim(), el, { throwOnError: false, displayMode: display });
    // Un clic rend la formule modifiable.
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.focus();
      view.dispatch({ selection: { anchor: view.posAtDOM(el) + (display ? 2 : 1) }, userEvent: 'select' });
    });
    return el;
  }
}
