/** « [[ » propose les notes : on choisit un titre au lieu de le retaper. */
import { autocompletion, pickedCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { Transaction, type EditorState, type Extension, type TransactionSpec } from '@codemirror/state';
import { blockAt, settled } from './core.ts';
import { linkName } from '../../wiki.ts';
import { tr } from '../../i18n.ts';

export interface Choice {
  title: string;
  /** Où elle est rangée : départage deux titres qui se ressemblent. */
  place: string;
}

/** Le titre en cours de saisie autour de `pos`, ou `null` hors d'un lien. */
export function linkAt(state: EditorState, pos: number): { from: number; to: number; query: string; closed: boolean } | null {
  const line = state.doc.lineAt(pos);
  if (['code', 'fence', 'fence-end'].includes(blockAt(state, line).kind)) return null;
  const before = line.text.slice(0, pos - line.from);
  const query = /\[\[([^\][|\n]*)$/.exec(before)?.[1];
  // Un nombre impair d'accents graves : on est dans du code.
  if (query === undefined || before.split('`').length % 2 === 0) return null;
  const rest = /^([^\][|\n]*?)(?:\]\]|\\?\|)/.exec(line.text.slice(pos - line.from));
  return { from: pos - query.length, to: pos + (rest?.[1].length ?? 0), query, closed: !!rest };
}

/** Écrit le titre choisi, ferme le lien au besoin et place le curseur après lui. */
export function pickNote(state: EditorState, pos: number, title: string): TransactionSpec | null {
  const link = linkAt(state, pos);
  if (!link) return null;
  const { from, to, closed } = link;
  const shut = state.sliceDoc(to, to + 2) === ']]';
  return {
    changes: { from, to, insert: closed ? title : `${title}]]` },
    selection: { anchor: from + title.length + (closed && !shut ? 0 : 2) },
    annotations: [settled.of(true), Transaction.userEvent.of('input.complete')],
    scrollIntoView: true
  };
}

export function suggestNotes(find: (query: string) => Choice[]): Extension {
  const source = (context: CompletionContext): CompletionResult | null => {
    // On écrit dans une case de tableau : le curseur du texte est resté ailleurs.
    if (context.view && !context.view.hasFocus) return null;
    const link = linkAt(context.state, context.pos);
    if (!link) return null;
    const option = (title: string, detail: string): Completion => ({
      label: title,
      detail,
      apply: (view, picked) => {
        const spec = pickNote(view.state, view.state.selection.main.head, title);
        if (spec) view.dispatch(spec, { annotations: pickedCompletion.of(picked) });
      }
    });
    const found = find(link.query);
    const options = found.map((n) => option(linkName(n.title), n.place));
    const typed = linkName(link.query);
    if (typed && !options.some((o) => o.label.toLowerCase() === typed.toLowerCase())) options.push(option(typed, tr('new note')));
    // Déjà trié, et sans tenir compte des accents : l'ordre reçu est le bon.
    return { from: link.from, to: context.pos, options, filter: false };
  };
  return autocompletion({ override: [source], icons: false });
}
