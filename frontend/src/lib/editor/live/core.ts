/**
 * L'état de l'éditeur : la lecture des lignes, et les règles que suit toute
 * modification avant d'être appliquée. Le document est le texte Markdown
 * lui-même : rien n'est converti, donc rien ne peut se perdre.
 */
import { Annotation, EditorSelection, EditorState, Facet, StateEffect, StateField, Transaction, type Extension, type Line, type StateCommand, type TransactionSpec } from '@codemirror/state';
import { isProse, readBlocks, readLine, type Block } from './blocks.ts';
import { replaceText, spansOf, type Edited, type Typing } from './edit.ts';
import type { Span } from './inline.ts';
import { questionBreak } from '../../utils/cards.ts';

/** Les formules sont-elles mises en forme (réglage de l'utilisateur) ? */
export const mathOn = Facet.define<boolean, boolean>({ combine: (v) => v[0] ?? false });

/** Modification déjà mise d'aplomb, ou venue d'ailleurs que du clavier. */
export const settled = Annotation.define<boolean>();

/** Texte remplacé par l'application (annulation, version restaurée) : déjà enregistré. */
export const foreign = Annotation.define<boolean>();

/** Les lignes telles qu'elles sont écrites. */
const readField = StateField.define<Block[]>({
  create: (state) => readBlocks(state.doc.toJSON(), state.facet(mathOn)),
  update: (blocks, tr) =>
    tr.docChanged || tr.startState.facet(mathOn) !== tr.state.facet(mathOn) ? readBlocks(tr.state.doc.toJSON(), tr.state.facet(mathOn)) : blocks
});

const caretLine = (state: EditorState): number => state.doc.lineAt(state.selection.main.head).number - 1;

/**
 * Première ligne du tableau en train d'être tapé, ou `null`. Dessiné dès que
 * « |---| » se lit, il chassait le curseur et la suite s'écrivait ailleurs : il
 * reste donc du texte jusqu'à ce que le curseur en sorte.
 */
const draftField = StateField.define<number | null>({
  create: () => null,
  update(draft, tr) {
    if (!tr.docChanged && !tr.selection) return draft;
    const blocks = tr.state.field(readField);
    const at = caretLine(tr.state);
    if (blocks[at].kind === 'table') {
      if (draft !== null) return blocks[at].start;
      const byHand = (tr.isUserEvent('input.type') || tr.isUserEvent('delete') || tr.annotation(Transaction.userEvent) === 'input') && tr.docChanged;
      return byHand && tr.startState.field(readField)[caretLine(tr.startState)].kind !== 'table' ? blocks[at].start : null;
    }
    // Entrée vient d'ouvrir la ligne suivante : une rangée peut encore venir.
    const above = at > 0 ? blocks[at - 1] : null;
    const next = draft !== null && tr.docChanged && above?.kind === 'table' && tr.state.doc.line(at + 1).length === 0;
    return next ? above.start : null;
  }
});

export const blocksField = StateField.define<Block[]>({
  create: (state) => state.field(readField),
  update(blocks, tr) {
    const read = tr.state.field(readField);
    const draft = tr.state.field(draftField);
    if (read === tr.startState.field(readField) && draft === tr.startState.field(draftField)) return blocks;
    if (draft === null) return read;
    return read.map((b, i) => (b.kind === 'table' && b.start === draft ? readLine(tr.state.doc.line(i + 1).text, i) : b));
  }
});

export const setTyping = StateEffect.define<Typing | null>();

export const typingField = StateField.define<Typing | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setTyping)) return e.value;
    return tr.docChanged || tr.selection ? null : value;
  }
});

/**
 * Accent, idéogramme : le clavier compose encore. Retoucher la ligne à ce
 * moment casserait la saisie, le texte attend donc tel quel et les règles
 * s'appliquent une fois le caractère fini.
 */
interface Held {
  /** Les lignes avant la composition, et la place du texte composé dans celles-ci. */
  base: Region;
  from: number;
  to: number;
  typing: Typing | null;
  /** Dans le document actuel : fin des lignes, début et fin du texte composé. */
  end: number;
  at: number;
  until: number;
}
const setHeld = StateEffect.define<Held>();
const heldField = StateField.define<Held | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setHeld)) return e.value;
    if (!value || tr.annotation(settled)) return null;
    if (!tr.docChanged) return value;
    if (!tr.isUserEvent('input.type')) return null;
    return { ...value, end: tr.changes.mapPos(value.end, 1), at: tr.changes.mapPos(value.at, -1), until: tr.changes.mapPos(value.until, 1) };
  }
});

export const blockAt = (state: EditorState, line: Line): Block => state.field(blocksField)[line.number - 1];

/** Début du texte de la ligne, une fois les symboles passés. */
export const contentStart = (state: EditorState, line: Line): number => line.from + (isProse(blockAt(state, line)) ? blockAt(state, line).prefix : 0);

export interface Region {
  from: number;
  to: number;
  text: string;
  blocks: Block[];
}

/** Les lignes entières qui contiennent [from, to]. */
export function region(state: EditorState, from: number, to: number): Region {
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(to);
  return {
    from: first.from,
    to: last.to,
    text: state.sliceDoc(first.from, last.to),
    blocks: state.field(blocksField).slice(first.number - 1, last.number)
  };
}

export function lineSpans(state: EditorState, line: Line): Span[] {
  const r = region(state, line.from, line.to);
  return spansOf(r.text, r.blocks, state.facet(mathOn)).map((s) => ({
    ...s,
    from: s.from + line.from,
    openTo: s.openTo + line.from,
    closeFrom: s.closeFrom + line.from,
    to: s.to + line.from
  }));
}

/** Transaction qui remplace une région, réduite à ce qui change vraiment. */
export function commit(r: Region, done: Edited, userEvent: string): TransactionSpec {
  let start = 0;
  let end = 0;
  const max = Math.min(r.text.length, done.text.length);
  while (start < max && r.text[start] === done.text[start]) start++;
  while (end < max - start && r.text[r.text.length - 1 - end] === done.text[done.text.length - 1 - end]) end++;
  return {
    changes: { from: r.from + start, to: r.from + r.text.length - end, insert: done.text.slice(start, done.text.length - end) },
    selection: EditorSelection.range(r.from + done.from, r.from + done.to),
    effects: setTyping.of(done.typing),
    annotations: [settled.of(true), Transaction.userEvent.of(userEvent)],
    scrollIntoView: true
  };
}

/** Lignes d'un bloc qui n'en a qu'une seule forme : tableau, formule, code. */
interface Group {
  from: number;
  to: number;
  /** Ce qui ne se supprime qu'avec le bloc entier. */
  sealed: [number, number][];
}

function groupsIn(state: EditorState, from: number, to: number): Group[] {
  const blocks = state.field(blocksField);
  const out: Group[] = [];
  const doc = state.doc;
  for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
    const b = blocks[n - 1];
    if (b.kind !== 'fence' && b.kind !== 'fence-end' && b.kind !== 'code' && b.kind !== 'table' && b.kind !== 'math') continue;
    const first = doc.line(b.start + 1);
    const last = doc.line(b.end + 1);
    // Le saut de ligne voisin est compris : sans lui, le bloc avalerait le texte d'à côté.
    const before = Math.max(0, first.from - 1);
    const after = Math.min(doc.length, last.to + 1);
    const code = blocks[b.start].kind === 'fence';
    const closed = blocks[b.end].kind === 'fence-end';
    const sealed: [number, number][] = code
      ? [[before, Math.min(doc.length, first.to + 1)], ...(closed ? [[Math.max(first.to, last.from - 1), after] as [number, number]] : [])]
      : [[before, after]];
    out.push({ from: first.from, to: last.to, sealed });
    n = b.end + 1;
  }
  return out;
}

/** La question effacée, son « :: » n'a plus lieu d'être : il reste la réponse. */
function withoutLoneGap(done: Edited, insert: string): Edited {
  if (insert.includes(':')) return done;
  const start = done.text.lastIndexOf('\n', done.from - 1) + 1;
  const rest = done.text.slice(start);
  const prefix = readLine(rest.split('\n', 1)[0]).prefix;
  const gap = /^[ \t]*::[ \t]+/.exec(rest.slice(prefix))?.[0].length;
  if (!gap) return done;
  const at = start + prefix;
  return { ...done, text: done.text.slice(0, at) + done.text.slice(at + gap), from: at, to: at };
}

const NEW_FENCE = /^\s{0,3}```$/;

/**
 * Trois accents graves tapés en fin de code : le bloc est déjà refermé, on en
 * sort donc. Un second trait ouvrirait un autre bloc sur le texte qui suit.
 */
function closeFence(state: EditorState, at: number, block: Block, event: string): TransactionSpec | null {
  const { doc } = state;
  const line = doc.lineAt(at);
  if (at !== line.to || !NEW_FENCE.test(`${line.text}\``) || line.number !== block.end) return null;
  if (state.field(blocksField)[block.end].kind !== 'fence-end') return null;
  const alone = line.number === block.start + 2;
  const from = alone ? line.from : line.from - 1;
  const end = doc.line(block.end + 1).to;
  const next = block.end + 2 <= doc.lines ? doc.line(block.end + 2) : null;
  const free = next !== null && isProse(blockAt(state, next));
  return {
    changes: [{ from, to: line.to }, ...(free ? [] : [{ from: end, insert: '\n' }])],
    selection: { anchor: (free ? contentStart(state, next) : end + 1) - (line.to - from) },
    annotations: [settled.of(true), Transaction.userEvent.of(event)],
    scrollIntoView: true
  };
}

/** Fait suivre à une frappe, une suppression ou un collage les règles d'`edit.ts`. */
function settle(tr: Transaction): Transaction | TransactionSpec | readonly TransactionSpec[] {
  if (!tr.docChanged || tr.annotation(settled) || !(tr.isUserEvent('input') || tr.isUserEvent('delete'))) return tr;
  if (tr.startState.field(heldField) && tr.isUserEvent('input.type')) return tr;
  const changes: { from: number; to: number; insert: string }[] = [];
  tr.changes.iterChanges((from, to, _a, _b, text) => changes.push({ from, to, insert: text.toString() }));
  if (changes.length !== 1) return tr;

  const state = tr.startState;
  const doc = state.doc;
  let { from, to } = changes[0];
  const { insert } = changes[0];
  const event = tr.annotation(Transaction.userEvent) ?? 'input';

  const groups = groupsIn(state, from, to);
  const block = blockAt(state, doc.lineAt(from));
  if (block.kind === 'code' && doc.lineAt(to).number - 1 <= block.end && blockAt(state, doc.lineAt(to)).kind === 'code') {
    return (from === to && insert === '`' && closeFence(state, from, block, event)) || tr;
  }
  if (from < to) {
    const seals = groups.filter((g) => !(from <= g.from && to >= g.to)).flatMap((g) => g.sealed);
    const hit = seals.filter(([a, b]) => from < b && to > a);
    if (hit.length) {
      // Le début ou la fin d'un bloc reste en place ; le reste de la sélection s'efface.
      const parts: { from: number; to: number; insert: string }[] = [];
      let at = from;
      for (const [a, b] of [...hit, [to, to]]) {
        if (a > at) parts.push({ from: at, to: Math.min(a, to), insert: '' });
        at = Math.max(at, b);
      }
      if (!parts.length) return [];
      if (parts[0].from === from) parts[0].insert = insert;
      const caret = parts[0].from + parts[0].insert.length;
      return { changes: parts, selection: { anchor: caret }, annotations: [settled.of(true), Transaction.userEvent.of(event)], scrollIntoView: true };
    }
  }

  const first = doc.lineAt(from);
  const last = doc.lineAt(to);
  const start = contentStart(state, first);
  if (from < start) {
    if (from === to) from = to = insert.startsWith('\n') ? first.from : start;
    else {
      from = first.from;
      if (to < start) to = start;
    }
  }
  // Deux lignes se rejoignent : la puce ou le dièse de la seconde s'en va avec le saut de ligne.
  if (last.number > first.number && from > first.from && to < contentStart(state, last)) to = contentStart(state, last);

  // Le séparateur d'une question part en entier, ou pas du tout.
  if (from < to) {
    for (const line of [first, last]) {
      const gap = isProse(blockAt(state, line)) ? questionBreak(state.sliceDoc(contentStart(state, line), line.to), true) : null;
      if (!gap) continue;
      const base = contentStart(state, line);
      if (from < base + gap[1] && to > base + gap[0]) {
        from = Math.min(from, base + gap[0]);
        to = Math.max(to, base + gap[1]);
      }
    }
  }

  const r = region(state, from, to);
  // Une mise en forme en attente l'est au curseur : supprimer ce qui le suit ne la concerne pas.
  const typing = changes[0].to === state.selection.main.head ? state.field(typingField) : null;
  const done = withoutLoneGap(replaceText(r.text, spansOf(r.text, r.blocks, state.facet(mathOn)), from - r.from, to - r.from, insert, typing), insert);

  const raw = r.text.slice(0, changes[0].from - r.from) + insert + r.text.slice(changes[0].to - r.from);
  if (tr.isUserEvent('input.type.compose') && done.text !== raw) {
    const at = changes[0].from;
    const held: Held = { base: r, from: from - r.from, to: to - r.from, typing, end: r.from + raw.length, at, until: at + insert.length };
    return [tr, { effects: setHeld.of(held) }];
  }

  // La liste a déjà posé sa puce : retaper « - » par habitude n'en ajoute pas une seconde.
  const twice = insert === ' ' ? /^(\s*)(?:[-*+]|\d+[.)])\s+((?:[-*+]|\d+[.)]) )$/.exec(done.text) : null;
  if (twice) {
    const line = twice[1] + twice[2];
    return commit(r, { ...done, text: line, from: line.length, to: line.length }, event);
  }
  // Trois accents graves : le bloc de code s'ouvre et se referme aussitôt.
  if (insert === '`' && NEW_FENCE.test(done.text)) {
    const tail = last.number === doc.lines ? '\n' : '';
    return commit(r, { ...done, text: `${done.text}\n\n\`\`\`${tail}`, from: done.text.length + 1, to: done.text.length + 1 }, event);
  }
  const same = from === changes[0].from && to === changes[0].to && done.text === raw;
  if (same && !typing && !done.typing && done.from + r.from === from + insert.length) return tr;
  return commit(r, done, event);
}

/** Le caractère est composé : il prend sa place comme une frappe ordinaire. */
export const settleHeld: StateCommand = ({ state, dispatch }) => {
  const held = state.field(heldField, false);
  if (!held) return false;
  const { base, from, to, typing } = held;
  const insert = state.sliceDoc(held.at, held.until);
  const now = { ...base, text: state.sliceDoc(base.from, held.end) };
  // Composition abandonnée : tout redevient comme avant.
  const done =
    insert || from < to
      ? withoutLoneGap(replaceText(base.text, spansOf(base.text, base.blocks, state.facet(mathOn)), from, to, insert, typing), insert)
      : { text: base.text, from, to, typing };
  dispatch(state.update(commit(now, done, 'input.type')));
  return true;
};

/** Le curseur ne se pose que là où l'on peut écrire. */
function place(tr: Transaction): Transaction | readonly TransactionSpec[] {
  if (tr.docChanged || !tr.selection || !tr.selection.main.empty || tr.selection.ranges.length > 1) return tr;
  const state = tr.startState;
  const doc = state.doc;
  const at = tr.selection.main.head;
  const line = doc.lineAt(at);
  const closed = (n: number): boolean => ['hr', 'fence', 'fence-end', 'table'].includes(state.field(blocksField)[n - 1].kind);
  let to = at;
  if (closed(line.number)) {
    const down = at >= state.selection.main.head;
    const seek = (step: number): number => {
      let n = line.number;
      while (n >= 1 && n <= doc.lines && closed(n)) n += step;
      return n >= 1 && n <= doc.lines ? n : 0;
    };
    const n = seek(down ? 1 : -1) || seek(down ? -1 : 1);
    if (!n) return tr;
    const target = doc.line(n);
    to = n > line.number ? contentStart(state, target) : target.to;
  } else {
    const start = contentStart(state, line);
    to = Math.max(at, start);
    const gap = isProse(blockAt(state, line)) ? questionBreak(state.sliceDoc(start, line.to), true) : null;
    if (gap && to > start + gap[0] && to < start + gap[1]) to = start + gap[1];
  }
  return to === at ? tr : [tr, { selection: { anchor: to }, sequential: true }];
}

/** Un tableau collé se dessine aussitôt : le curseur passe dessous. */
function below(tr: Transaction): Transaction | readonly TransactionSpec[] {
  if (!tr.docChanged || !(tr.isUserEvent('input.paste') || tr.isUserEvent('input.drop'))) return tr;
  const { doc } = tr.state;
  const b = tr.state.field(blocksField)[caretLine(tr.state)];
  if (b.kind !== 'table') return tr;
  const end = doc.line(b.end + 1).to;
  const last = end === doc.length;
  return [tr, { ...(last ? { changes: { from: end, insert: '\n' } } : {}), selection: { anchor: end + 1 }, sequential: true }];
}

/** `source` : les symboles sont visibles, le texte se modifie donc sans règle. */
export function core(math: boolean, source = false): Extension {
  const rules = [EditorState.transactionFilter.of(settle), EditorState.transactionFilter.of(place), EditorState.transactionFilter.of(below)];
  return [mathOn.of(math), readField, draftField, blocksField, typingField, heldField, source ? [] : rules];
}
