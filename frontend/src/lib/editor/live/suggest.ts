/** « [[ » propose les notes : on choisit un titre au lieu de le retaper. */
import { autocompletion, pickedCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { Transaction, type EditorState, type Extension, type Line, type TransactionSpec } from '@codemirror/state';
import { blockAt, settled } from './core.ts';
import { linkName } from '../../wiki.ts';
import { tr } from '../../i18n.ts';

export interface Choice {
  title: string;
  /** Où elle est rangée : départage deux titres qui se ressemblent. */
  place: string;
}

/** Le titre en cours de saisie dans `text` autour de `at`, ou `null` hors d'un lien. */
export function linkIn(text: string, at: number): { from: number; to: number; query: string; closed: boolean } | null {
  const before = text.slice(0, Math.max(0, at));
  const query = /\[\[([^\][|\n]*)$/.exec(before)?.[1];
  // Un nombre impair d'accents graves : on est dans du code.
  if (query === undefined || before.split('`').length % 2 === 0) return null;
  const rest = /^([^\][|\n]*?)(?:\]\]|\\?\|)/.exec(text.slice(at));
  return { from: at - query.length, to: at + (rest?.[1].length ?? 0), query, closed: !!rest };
}

/** Met le titre choisi à la place, ferme le lien au besoin ; `caret` : juste après le lien. */
export function fillLink(text: string, at: number, title: string): { from: number; to: number; insert: string; caret: number } | null {
  const link = linkIn(text, at);
  if (!link) return null;
  const { from, to, closed } = link;
  const shut = text.startsWith(']]', to);
  return { from, to, insert: closed ? title : `${title}]]`, caret: from + title.length + (closed && !shut ? 0 : 2) };
}

const inCode = (state: EditorState, line: Line): boolean => ['code', 'fence', 'fence-end'].includes(blockAt(state, line).kind);

export function pickNote(state: EditorState, pos: number, title: string): TransactionSpec | null {
  const line = state.doc.lineAt(pos);
  const edit = inCode(state, line) ? null : fillLink(line.text, pos - line.from, title);
  return (
    edit && {
      changes: { from: line.from + edit.from, to: line.from + edit.to, insert: edit.insert },
      selection: { anchor: line.from + edit.caret },
      annotations: [settled.of(true), Transaction.userEvent.of('input.complete')],
      scrollIntoView: true
    }
  );
}

/** Ce que la liste propose : les notes trouvées, puis le titre tapé si aucune ne le porte. */
export function offers(find: (query: string) => Choice[], query: string): Choice[] {
  const found = find(query).map((n) => ({ title: linkName(n.title), place: n.place }));
  const typed = linkName(query);
  const known = !typed || found.some((n) => n.title.toLowerCase() === typed.toLowerCase());
  return known ? found : [...found, { title: typed, place: tr('new note') }];
}

export function suggestNotes(find: (query: string) => Choice[]): Extension {
  const source = (context: CompletionContext): CompletionResult | null => {
    // On écrit dans une case de tableau, qui a sa propre liste.
    if (context.view && !context.view.hasFocus) return null;
    const line = context.state.doc.lineAt(context.pos);
    const link = inCode(context.state, line) ? null : linkIn(line.text, context.pos - line.from);
    if (!link) return null;
    const options = offers(find, link.query).map(({ title, place }): Completion => ({
      label: title,
      detail: place,
      apply: (view, picked) => {
        const spec = pickNote(view.state, view.state.selection.main.head, title);
        if (spec) view.dispatch(spec, { annotations: pickedCompletion.of(picked) });
      }
    }));
    // Déjà trié, et sans tenir compte des accents : l'ordre reçu est le bon.
    return { from: line.from + link.from, to: context.pos, options, filter: false };
  };
  return autocompletion({ override: [source], icons: false });
}
