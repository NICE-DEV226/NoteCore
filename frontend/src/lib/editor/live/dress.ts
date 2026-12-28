/** Habille le texte : cache les symboles et montre ce qu'ils veulent dire. */
import { EditorState, RangeSet, StateField, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { blocksField, blockAt, lineSpans } from './core.ts';
import { isProse, type Block } from './blocks.ts';
import { questionBreak } from '../../utils/cards.ts';
import { GapWidget, ImageWidget, MarkerWidget, MathWidget, RuleWidget, services, TaskWidget } from './widgets.ts';
import { TableWidget } from './tableWidget.ts';

const hidden = Decoration.replace({});
const depthOf = (b: Block): number => Math.min(8, Math.floor(b.level / 2));

function dressLine(state: EditorState, number: number, out: Range<Decoration>[], atoms: Range<Decoration>[]): void {
  const line = state.doc.line(number);
  const b = blockAt(state, line);
  const replace = (from: number, to: number, deco: Decoration): void => {
    if (from >= to) return;
    out.push(deco.range(from, to));
    atoms.push(deco.range(from, to));
  };
  const look = (className: string, style?: string): void => {
    out.push(Decoration.line({ class: className, ...(style ? { attributes: { style } } : {}) }).range(line.from));
  };

  if (b.kind === 'hr') return replace(line.from, line.to, Decoration.replace({ widget: new RuleWidget() }));
  if (b.kind === 'code') return look('cm-codeline');
  if (b.kind === 'fence' || b.kind === 'fence-end') {
    look(b.kind === 'fence' ? 'cm-codeline cm-fence' : 'cm-codeline cm-fence cm-fence-end');
    return replace(line.from, line.to, hidden);
  }
  if (!isProse(b)) return;

  if (line.length === 0) return look('cm-blank');
  const start = line.from + b.prefix;
  if (b.quote) look('cm-quote');
  if (b.kind === 'heading') look(`cm-h cm-h${b.level}`);
  if (b.kind === 'item') {
    look(b.done ? 'cm-item cm-done' : 'cm-item', `--depth:${depthOf(b)}`);
    replace(line.from, start, Decoration.replace({ widget: b.done === null ? new MarkerWidget(b.marker, depthOf(b)) : new TaskWidget(b.done) }));
  } else replace(line.from, start, hidden);

  const gap = questionBreak(line.text.slice(b.prefix), true);
  if (gap) {
    look('cm-card');
    if (gap[0] > 0) out.push(Decoration.mark({ class: 'cm-question' }).range(start, start + gap[0]));
    replace(start + gap[0], start + gap[1], Decoration.replace({ widget: new GapWidget(start + gap[1] === line.to) }));
  }

  const { from: caret, to: caretEnd } = state.selection.main;
  for (const s of lineSpans(state, line)) {
    if (s.type === 'image') {
      replace(s.from, s.to, Decoration.replace({ widget: new ImageWidget(s.data) }));
    } else if (s.type === 'math') {
      const engine = state.facet(services).katex;
      if (!engine || (caret <= s.to && caretEnd >= s.from)) out.push(Decoration.mark({ class: 'cm-tex' }).range(s.from, s.to));
      else out.push(Decoration.replace({ widget: new MathWidget(s.data, false, engine) }).range(s.from, s.to));
    } else {
      replace(s.from, s.openTo, hidden);
      replace(s.closeFrom, s.to, hidden);
      out.push(Decoration.mark({ class: `cm-${s.type}` }).range(s.openTo, s.closeFrom));
    }
  }
}

const lines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet = Decoration.none;
    atoms: DecorationSet = Decoration.none;
    constructor(view: EditorView) {
      this.build(view);
    }
    update(u: ViewUpdate): void {
      if (u.docChanged || u.viewportChanged || u.selectionSet || u.startState.facet(services) !== u.state.facet(services)) this.build(u.view);
    }
    build(view: EditorView): void {
      const out: Range<Decoration>[] = [];
      const atoms: Range<Decoration>[] = [];
      const { doc } = view.state;
      let last = 0;
      for (const { from, to } of view.visibleRanges) {
        for (let n = Math.max(last + 1, doc.lineAt(from).number); n <= doc.lineAt(to).number; n++) {
          dressLine(view.state, n, out, atoms);
          last = n;
        }
      }
      this.decorations = Decoration.set(out, true);
      this.atoms = Decoration.set(atoms, true);
    }
  },
  {
    decorations: (p) => p.decorations,
    provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atoms ?? RangeSet.empty)
  }
);

/** Les blocs de plusieurs lignes : le nombre de lignes affichées en dépend, d'où un champ d'état. */
function wholes(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = [];
  const blocks = state.field(blocksField);
  const { from: caret, to: caretEnd } = state.selection.main;
  for (let i = 0; i < blocks.length; i = blocks[i].end + 1) {
    const b = blocks[i];
    if (b.kind !== 'table' && b.kind !== 'math') continue;
    const from = state.doc.line(b.start + 1).from;
    const to = state.doc.line(b.end + 1).to;
    const source = state.sliceDoc(from, to);
    if (b.kind === 'table') out.push(Decoration.replace({ widget: new TableWidget(source), block: true }).range(from, to));
    else {
      const engine = state.facet(services).katex;
      if (engine && (caret > to || caretEnd < from)) out.push(Decoration.replace({ widget: new MathWidget(source, true, engine), block: true }).range(from, to));
    }
  }
  return Decoration.set(out);
}

const blocks = StateField.define<DecorationSet>({
  create: wholes,
  update: (set, tr) =>
    tr.docChanged || tr.selection || tr.startState.facet(services) !== tr.state.facet(services) ? wholes(tr.state) : set,
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))]
});

export const dress: Extension = [blocks, lines];
