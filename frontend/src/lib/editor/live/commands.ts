/** Les touches de l'éditeur, quand des symboles cachés entourent le curseur. */
import { EditorSelection, findClusterBreak, Transaction, type EditorState, type Line, type StateCommand, type TransactionSpec } from '@codemirror/state';
import { insertNewlineAndIndent } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';
import { isAtom, type SpanType } from './inline.ts';
import { blockAt, blocksField, commit, contentStart, lineSpans, mathOn, region, setTyping, settled, typingField } from './core.ts';
import { isProse, type Block } from './blocks.ts';
import { activeTypes, nextPrefix, renumber, setLineStyle, toggleType, type Edited, type LineStyle } from './edit.ts';
import { questionBreak } from '../../utils/cards.ts';

/** Passages invisibles d'une ligne, positions dans le document. */
export function hiddenIn(state: EditorState, at: number): { from: number; to: number; whole: boolean }[] {
  const line = state.doc.lineAt(at);
  const block = blockAt(state, line);
  if (!isProse(block)) return [];
  const out = lineSpans(state, line).flatMap((s) =>
    isAtom(s)
      ? s.type === 'image'
        ? [{ from: s.from, to: s.to, whole: true }]
        : []
      : [
          { from: s.from, to: s.openTo, whole: false },
          { from: s.closeFrom, to: s.to, whole: false }
        ]
  );
  const gap = questionBreak(line.text.slice(block.prefix), true);
  if (gap) out.push({ from: line.from + block.prefix + gap[0], to: line.from + block.prefix + gap[1], whole: true });
  return out;
}

/** Position atteinte en passant les symboles qui touchent `at`. */
export function skip(state: EditorState, at: number, forward: boolean): number {
  const hidden = hiddenIn(state, at).filter((h) => !h.whole);
  let pos = at;
  for (let next: { from: number; to: number } | undefined; (next = hidden.find((h) => (forward ? h.from === pos : h.to === pos))); ) {
    pos = forward ? next.to : next.from;
  }
  return pos;
}

const erase = (from: number, to: number, event: string, insert = ''): TransactionSpec => ({
  changes: { from, to, insert },
  selection: { anchor: from },
  userEvent: event,
  scrollIntoView: true
});
/** Suppression voulue telle quelle : une puce, un trait. */
const exactly = (from: number, to: number, anchor = from): TransactionSpec => ({
  changes: { from, to },
  selection: { anchor },
  annotations: [settled.of(true), Transaction.userEvent.of('delete')],
  scrollIntoView: true
});

export const backspace: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head);
  const block = blockAt(state, line);
  const start = contentStart(state, line);
  const at = skip(state, main.head, false);
  const send = (spec: TransactionSpec): true => {
    dispatch(state.update(spec));
    return true;
  };

  if (isProse(block) && at <= start && block.prefix > 0) return send(exactly(line.from, start, line.from + Math.max(0, main.head - start)));
  if (at === line.from) {
    if (line.number === 1) return true;
    const above = state.doc.line(line.number - 1);
    const kind = blockAt(state, above).kind;
    if (kind === 'hr') return send(exactly(above.from, line.from, above.from));
    if (kind === 'fence') {
      // Premier caractère d'un bloc de code : vide, il s'en va ; sinon rien à joindre.
      const end = state.doc.line(block.end + 1);
      const empty = state.sliceDoc(line.from, end.to).replace(/```\s*$/, '').trim() === '';
      return empty ? send(exactly(above.from, end.to)) : true;
    }
    if (kind === 'fence-end' || kind === 'table' || kind === 'math') {
      if (kind === 'fence-end') return send({ selection: { anchor: state.doc.line(Math.max(above.number - 1, 1)).to }, scrollIntoView: true });
      return true;
    }
    return send(erase(above.to, line.from, 'delete.backward'));
  }
  const whole = hiddenIn(state, at).find((h) => h.whole && h.to === at);
  if (whole) {
    const gap = state.sliceDoc(whole.from, whole.to).trim() === '::';
    return send(erase(whole.from, whole.to, 'delete.backward', gap ? ' ' : ''));
  }
  const from = line.from + findClusterBreak(line.text, at - line.from, false);
  return send(erase(from, at, 'delete.backward'));
};

export const deleteForward: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head);
  const at = skip(state, main.head, true);
  const send = (spec: TransactionSpec): true => {
    dispatch(state.update(spec));
    return true;
  };
  if (at === line.to) {
    if (line.number === state.doc.lines) return true;
    const below = state.doc.line(line.number + 1);
    const kind = blockAt(state, below).kind;
    if (kind === 'hr') return send(exactly(line.to, below.to));
    const own = blockAt(state, line).kind;
    if (kind === 'fence' || kind === 'table' || kind === 'math' || (own === 'code' && kind === 'fence-end')) return true;
    return send(erase(line.to, below.from, 'delete.forward'));
  }
  const whole = hiddenIn(state, at).find((h) => h.whole && h.from === at);
  if (whole) {
    const gap = state.sliceDoc(whole.from, whole.to).trim() === '::';
    return send(erase(whole.from, whole.to, 'delete.forward', gap ? ' ' : ''));
  }
  const to = line.from + findClusterBreak(line.text, at - line.from, true);
  return send(erase(at, to, 'delete.forward'));
};

const LANGUAGES = new Set(
  ('python py javascript js typescript ts jsx tsx java kotlin scala c cpp c++ csharp c# go golang rust php ruby perl lua swift dart r matlab ' +
    'julia haskell html xml css scss json yaml yml toml sql graphql bash sh shell zsh powershell dockerfile latex markdown md text txt').split(' ')
);

/**
 * « ```python » tapé d'une traite : le bloc s'ouvre au troisième accent, et le
 * nom du langage tombe dans le code. Entrée le remet sur la ligne d'ouverture.
 */
function nameLanguage(state: EditorState, line: Line, block: Block): TransactionSpec | null {
  const { main } = state.selection;
  const only = block.kind === 'code' && line.number === block.start + 2 && line.number === block.end;
  if (!only || !main.empty || main.head !== line.to || !LANGUAGES.has(line.text.toLowerCase())) return null;
  const fence = state.doc.line(block.start + 1);
  if (!fence.text.endsWith('```')) return null;
  return {
    changes: [
      { from: fence.to, insert: line.text },
      { from: line.from, to: line.to }
    ],
    selection: { anchor: line.to },
    annotations: [settled.of(true), Transaction.userEvent.of('input')],
    scrollIntoView: true
  };
}

export const enter: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection;
  const line = state.doc.lineAt(main.from);
  const block = blockAt(state, line);
  if (!isProse(block)) {
    // « ``` » puis Entrée : le curseur est déjà dans le bloc.
    if (main.empty && block.kind === 'code' && line.length === 0 && line.number === block.start + 2 && line.number === block.end) return true;
    const named = nameLanguage(state, line, block);
    if (!named) return insertNewlineAndIndent({ state, dispatch });
    dispatch(state.update(named));
    return true;
  }
  const start = contentStart(state, line);
  const prefix = nextPrefix(line.text);

  if (main.empty && start === line.to && block.prefix > 0 && block.kind !== 'heading') {
    // Puce vide : la liste est finie. Retirée d'un cran si elle était en retrait.
    const less = block.kind === 'item' && !block.quote ? Math.min(2, block.level) : 0;
    dispatch(state.update(less && /^ {2}/.test(line.text) ? exactly(line.from, line.from + less, main.head - less) : exactly(line.from, start)));
    return true;
  }
  if (main.empty && !prefix) {
    const gap = questionBreak(line.text.slice(block.prefix), true);
    // Question écrite, réponse vide : Entrée passe à la réponse.
    if (gap && start + gap[1] === line.to && main.head <= start + gap[0]) {
      dispatch(state.update({ selection: { anchor: line.to }, scrollIntoView: true }));
      return true;
    }
  }
  if (main.empty && block.kind === 'heading' && main.head <= start) {
    dispatch(
      state.update({
        changes: { from: line.from, insert: '\n' },
        selection: { anchor: main.head + 1 },
        annotations: [settled.of(true), Transaction.userEvent.of('input')],
        scrollIntoView: true
      })
    );
    return true;
  }

  const insert = `\n${prefix}`;
  // Le blanc qui suivait le curseur ne doit pas ouvrir la ligne suivante.
  const to = main.to + (/^[ \t]*/.exec(state.sliceDoc(main.to, state.doc.lineAt(main.to).to))?.[0].length ?? 0);
  const added = state.update({ changes: { from: main.from, to, insert }, selection: { anchor: main.from + insert.length }, userEvent: 'input', scrollIntoView: true });
  if (!/\d/.test(prefix)) {
    dispatch(added);
    return true;
  }
  // Liste numérotée : les suivants se décalent dans la même étape.
  const after = added.state;
  const moved = renumber(after.doc.toJSON(), after.doc.lineAt(after.selection.main.head).number - 1);
  dispatch(
    state.update({
      changes: added.changes.compose(
        after.changes(moved.map((m) => ({ from: after.doc.line(m.line + 1).from, to: after.doc.line(m.line + 1).to, insert: m.text })))
      ),
      selection: after.selection,
      annotations: [settled.of(true), Transaction.userEvent.of('input')],
      scrollIntoView: true
    })
  );
  return true;
};

/** Retrait des puces et du code ; un paragraphe n'en a pas. */
export const indent =
  (less: boolean): StateCommand =>
  ({ state, dispatch }) => {
    const { from, to } = state.selection.main;
    const changes: { from: number; to?: number; insert?: string }[] = [];
    const doc = state.doc;
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
      const line = doc.line(n);
      const b = blockAt(state, line);
      if ((b.kind !== 'item' || b.quote) && b.kind !== 'code') continue;
      if (!less) changes.push({ from: line.from, insert: '  ' });
      else {
        const lead = /^(?: {1,2}|\t)/.exec(line.text)?.[0].length ?? 0;
        if (lead) changes.push({ from: line.from, to: line.from + lead });
      }
    }
    if (changes.length) dispatch(state.update({ changes, annotations: [settled.of(true), Transaction.userEvent.of('input.indent')] }));
    return true;
  };

/** Déplace le curseur d'un cran visible : les symboles ne comptent pas. */
export const move =
  (forward: boolean, extend: boolean, byWord: boolean) =>
  (view: EditorView): boolean => {
    const { state } = view;
    const { main } = state.selection;
    if (!main.empty && !extend && !byWord) return false;
    const line = state.doc.lineAt(main.head);
    let at = skip(state, main.head, forward);
    if (!forward && at <= contentStart(state, line)) at = line.from;
    let next = at;
    if (forward && at === line.to && at !== main.head) next = at;
    else {
      const start = EditorSelection.cursor(at);
      next = (byWord ? view.moveByGroup(start, forward) : view.moveByChar(start, forward)).head;
    }
    view.dispatch({ selection: extend ? EditorSelection.range(main.anchor, next) : EditorSelection.cursor(next), userEvent: 'select', scrollIntoView: true });
    return true;
  };

/** Flèche du bas après un bloc qui ferme la note : une ligne s'ajoute pour continuer. */
export const leaveLastBlock: StateCommand = ({ state, dispatch }) => {
  const { doc } = state;
  const line = doc.lineAt(state.selection.main.head);
  const rest = state.field(blocksField).slice(line.number);
  if (!rest.length || !rest.every((b) => ['fence', 'fence-end', 'table', 'hr'].includes(b.kind))) return false;
  dispatch(state.update({ changes: { from: doc.length, insert: '\n' }, selection: { anchor: doc.length + 1 }, annotations: settled.of(true), scrollIntoView: true }));
  return true;
};

type Act = (text: string, blocks: ReturnType<typeof region>['blocks'], from: number, to: number, math: boolean) => Edited | null;

/** Applique une fonction d'`edit.ts` aux lignes choisies ; `false` si elle n'a rien à faire. */
export const apply =
  (act: Act, event = 'input.format'): StateCommand =>
  ({ state, dispatch }) => {
    const { from, to } = state.selection.main;
    const r = region(state, from, to);
    const done = act(r.text, r.blocks, from - r.from, to - r.from, state.facet(mathOn));
    if (!done) return false;
    dispatch(state.update(commit(r, done, event)));
    return true;
  };

/** Mises en forme qui attendent la prochaine frappe, sans encore exister dans le texte. */
export function pending(state: EditorState): SpanType[] {
  const typing = state.field(typingField);
  if (!typing?.after) return typing?.next ?? [];
  const { head } = state.selection.main;
  const end = head - typing.after.gap;
  const start = end - typing.after.length;
  return lineSpans(state, state.doc.lineAt(head)).flatMap((s) => (s.closeFrom >= start && s.to <= end ? [s.type] : []));
}

/** Met en forme les mots choisis ; sans sélection, le mot touché ou la prochaine frappe. */
export const format =
  (type: SpanType): StateCommand =>
  ({ state, dispatch }) => {
    const { from: at, empty } = state.selection.main;
    const waiting = empty ? pending(state) : [];
    const on = waiting.includes(type);
    const r = region(state, at, at);
    const inside = activeTypes(r.text, r.blocks, at - r.from, at - r.from, state.facet(mathOn)).has(type);
    if (!waiting.length || (inside && !on)) return apply((text, blocks, from, to, math) => toggleType(text, blocks, from, to, type, math))({ state, dispatch });
    // « Gras » tapé une seconde fois l'éteint ; « Italique » s'y ajoute.
    const next = on ? waiting.filter((t) => t !== type) : [...waiting, type];
    dispatch(state.update({ effects: setTyping.of(next.length ? { next } : null) }));
    return true;
  };

export const lineStyle = (style: LineStyle): StateCommand => apply((text, blocks, from, to) => setLineStyle(text, blocks, from, to, style));
