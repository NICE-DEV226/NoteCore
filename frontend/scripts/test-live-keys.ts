// Une séance d'écriture entière, touche après touche, sans jamais voir un symbole.
import { EditorSelection, EditorState, type StateCommand, type Transaction } from '@codemirror/state';
import { blocksField, core, mathOn, settleHeld } from '../src/lib/editor/live/core.ts';
import { apply, backspace, deleteForward, enter, format, hiddenIn, indent, leaveLastBlock, lineStyle } from '../src/lib/editor/live/commands.ts';
import { isProse } from '../src/lib/editor/live/blocks.ts';
import { hide } from '../src/lib/editor/live/edit.ts';
import { fillLink, offers, pickNote } from '../src/lib/editor/live/suggest.ts';
import { nextClozeNumber } from '../src/lib/utils/cards.ts';
import { addColumn, addRow, dropColumn, dropRow, readTable, writeRow, writeTable } from '../src/lib/editor/live/table.ts';

let ok = true;
function check(name: string, got: unknown, want: unknown = true): void {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}${pass ? '' : `\n  reçu    ${JSON.stringify(got)}\n  attendu ${JSON.stringify(want)}`}`);
  if (!pass) ok = false;
}

/** « | » est le curseur, « ‹…› » la sélection. */
function open(sample: string): EditorState {
  const doc = sample.replace(/[‹›|]/g, '');
  const caret = sample.indexOf('|');
  const selection = caret >= 0 ? { anchor: caret } : { anchor: Math.max(0, sample.indexOf('‹')), head: Math.max(0, sample.indexOf('›') - 1) };
  return EditorState.create({ doc, selection, extensions: core(false) });
}
const show = (s: EditorState): string => {
  const { from, to, empty } = s.selection.main;
  const t = s.doc.toString();
  return empty ? `${t.slice(0, from)}|${t.slice(from)}` : `${t.slice(0, from)}‹${t.slice(from, to)}›${t.slice(to)}`;
};
const run = (s: EditorState, c: StateCommand): EditorState => {
  let next = s;
  c({ state: s, dispatch: (tr: Transaction) => (next = tr.state) });
  return next;
};
const typeIn = (s: EditorState, text: string): EditorState =>
  [...text].reduce((now, ch) => (ch === '\n' ? run(now, enter) : now.update(now.replaceSelection(ch), { userEvent: 'input.type' }).state), s);
const cut = (s: EditorState): EditorState => s.update(s.replaceSelection(''), { userEvent: 'delete.selection' }).state;
const bold = format('strong');
const italic = format('em');

const after = (sample: string, ...steps: (StateCommand | string)[]): string =>
  show(steps.reduce((s, step) => (typeof step === 'string' ? typeIn(s, step) : run(s, step)), open(sample)));

// Accent composé : le clavier pose « ^ », puis le remplace par « ê ».
let strict = true;
function compose(s: EditorState, ...steps: string[]): EditorState {
  let at: { from: number; to: number } = s.selection.main;
  for (const text of steps) {
    s = s.update({ changes: { from: at.from, to: at.to, insert: text }, selection: { anchor: at.from + text.length }, userEvent: 'input.type.compose' }).state;
    // Rien ne bouge sous le clavier tant que le caractère n'est pas fini.
    if (strict) check(`en composant « ${text} »`, s.sliceDoc(at.from, at.from + text.length), text);
    at = { from: at.from, to: at.from + text.length };
  }
  return run(s, settleHeld);
}
check('accent composé dans le gras, après un espace', show(typeIn(compose(typeIn(run(open('|'), bold), 'fête '), '^', 'ê'), 'tre')), '**fête être|**');
check('accent composé en premier dans le gras', show(typeIn(compose(run(open('|'), bold), '^', 'ê'), 'tre')), '**être|**');
check('accent composé après le gras retiré', show(typeIn(compose(run(typeIn(run(open('|'), bold), 'un'), bold), '^', 'ê'), 'x')), '**un**êx|');
check('accent composé puis abandonné', show(typeIn(compose(typeIn(run(open('|'), bold), 'un '), '^', ''), 'x')), '**un x|**');
check('accent composé sur une sélection', show(compose(open('a **‹bc** d›'), '^', 'ê')), 'a **ê|**');
check('accent composé au milieu d’un mot', show(compose(open('a **b|c**'), '^', 'ê')), 'a **bê|c**');

check('écrire une liste', after('|', '- un\ndeux\n\nfin'), '- un\n- deux\nfin|');
check('liste numérotée, les suivants se décalent', after('1. un|\n2. deux', '\nx'), '1. un\n2. x|\n3. deux');
check('puce vide en retrait : un cran de moins', after('- a\n  - |', '\n'), '- a\n- |');
check('retaper la puce par habitude', after('- un|', '\n- deux\n1. trois'), '- un\n- deux\n1. trois|');
check('case à cocher', after('- [x] fait|', '\nautre'), '- [x] fait\n- [ ] autre|');
check('titre puis texte', after('|', '# Titre\ntexte'), '# Titre\ntexte|');
check('Entrée au début d’un titre', after('# |Titre', enter), '\n# |Titre');
check('Entrée dans une puce, entre deux mots en gras', after('- **un| deux**', '\n'), '- **un**\n- **|deux**');
check('effacer au début d’un titre retire le titre', after('# |Titre', backspace), '|Titre');
check('… puis rejoint la ligne du dessus', after('a\n# |Titre', backspace, backspace), 'a|Titre');
check('supprimer en fin de ligne avale la puce suivante', after('a|\n- b', deleteForward), 'a|b');
check('effacer après un mot en gras', after('**mot**|', backspace), '**mo|**');
check('supprimer devant un mot en gras', after('|**mot**', deleteForward), '|**ot**'.replace('|**', '**|'));
check('effacer une lettre accentuée composée', after('e\u0301|', backspace), '|');
check('effacer un trait', after('a\n---\n|b', backspace), 'a\n|b');
check('gras, espace, gras retiré', after('|', bold, 'un deux', bold, ' trois'), '**un deux** trois|');
check('gras retiré après l’espace', after('|', bold, 'un ', bold, 'x'), '**un** x|');
check('gras demandé deux fois : rien', after('|', bold, bold, 'x'), 'x|');
check('gras et italique ensemble', after('|', bold, italic, 'x'), '***x|***');
check('italique ajouté après l’espace d’un gras', after('|', bold, 'un ', italic, 'x'), '**un** ***x|***');
check('gras retiré, italique gardé', after('|', bold, italic, 'un ', bold, 'x'), '***un*** *x|*');
check('italique retiré au bout, gras gardé', after('*a **b|***', italic, 'x'), '*a **b*****x|**');
check('gras retiré autour d’un mot, le curseur reste', after('**a *b*c|d**', bold), 'a *b*c|d');
check('supprimer après un espace en fin de gras', after('|', bold, 'un ', bold, deleteForward), '**un** |');
check('supprimer le mot suivant sans toucher au gras', after('|*mot*', bold, italic, 'a ', deleteForward), '***a** |ot*');
check('taper le Markdown marche toujours', after('|', '**un** et *deux*'), '**un** et *deux*|');
check('bloc de code ouvert et refermé', after('|', '```x'), '```\nx|\n```\n');
check('langage tapé après les accents', after('|', '```python\nx'), '```python\nx|\n```\n');
check('un mot de code qui n’est pas un langage', after('|', '```total\nx'), '```\ntotal\nx|\n```\n');
check('Entrée dans un bloc de code vide', after('|', '```\nx\n\ny'), '```\nx\n\ny|\n```\n');
check('langage déjà donné', after('```js\n|\n```', 'go\nx'), '```js\ngo\nx|\n```');
check('bloc refermé à la main', after('|', '```python\nprint(1)\n```\nsuite'), '```python\nprint(1)\n```\n\nsuite|');
check('bloc refermé à la main au-dessus d’un texte', after('```\nx|\n```\n- a', '\n```'), '```\nx\n```\n- |a');
check('bloc refermé à la main contre un autre bloc', after('```\nx|\n```\n```\ny\n```', '\n```'), '```\nx\n```\n|\n```\ny\n```');
check('bloc vide refermé à la main', after('|', '```\n```'), '```\n\n```\n|');
check('accents au milieu du code', after('```\n|\nb\n```', '``'), '```\n``|\nb\n```');
check('effacer un bloc de code vide', after('```\n|\n```', backspace), '|');
const TABLE = '| a |\n|---|\n| b |';

// --- un tableau tapé à la main ----------------------------------------------
const TYPED = '| A | B |\n|---|---|\n| un | deux |';
const kindsOf = (s: EditorState): string => s.field(blocksField).map((b) => b.kind).join(' ');
{
  let s = typeIn(open('- un\n|'), TYPED);
  check('tableau tapé : chaque lettre à sa place', show(s), `- un\n${TYPED}|`);
  check('… et du texte tant qu’on y écrit', kindsOf(s), 'item text text text');
  s = typeIn(s, '\n');
  check('… encore à la ligne suivante, vide', kindsOf(s), 'item text text text text');
  check('une autre ligne s’ajoute', show(typeIn(s, '| c | d |')), `- un\n${TYPED}\n| c | d ||`);
  check('une ligne ordinaire le termine', kindsOf(typeIn(s, 'fin')), 'item table table table text');
  check('une ligne vide aussi', kindsOf(typeIn(s, '\nfin')), 'item table table table text text');
  check('le curseur parti, il se dessine', kindsOf(s.update({ selection: { anchor: 2 } }).state), 'item table table table text');
}
check('un tableau déjà là reste dessiné', kindsOf(EditorState.create({ doc: TYPED, selection: { anchor: 4 }, extensions: core(false) })), 'table table table');
check('une ligne tapée sous un tableau le rejoint', show(typeIn(EditorState.create({ doc: `${TYPED}\n`, selection: { anchor: TYPED.length + 1 }, extensions: core(false) }), '| c | d |')), `${TYPED}\n| c | d ||`);
{
  const paste = (s: EditorState, text: string): EditorState => s.update(s.replaceSelection(text), { userEvent: 'input.paste' }).state;
  const s = paste(open('- un\n|'), TYPED);
  check('tableau collé : dessiné, le curseur dessous', [show(s), kindsOf(s)], [`- un\n${TYPED}\n|`, 'item table table table text']);
  check('tableau collé au-dessus d’un texte', show(paste(open('|\nfin'), TYPED)), `${TYPED}\n|fin`);
}
const at = (doc: string, anchor: number, head = anchor): EditorState => EditorState.create({ doc, selection: { anchor, head }, extensions: core(false) });
check('effacer sous un tableau ne l’abîme pas', run(at(`${TABLE}\nx`, TABLE.length + 1), backspace).doc.toString(), `${TABLE}\nx`);
check('question puis Entrée : la réponse', after('Capitale ?| :: ', '\nRome'), 'Capitale ? :: Rome|');
check('effacer entre question et réponse', after('Un :: |deux', backspace), 'Un| deux');
check('question effacée : la réponse reste', after('Un| :: deux', backspace, backspace), '|deux');
check('retrait', after('- a\n- b|', indent(false)), '- a\n  - b|');
check('un paragraphe n’a pas de retrait', after('b|', indent(false)), 'b|');
check('sortir d’un bloc qui ferme la note', after('```\nx|\n```', leaveLastBlock), '```\nx\n```\n|');
check('style de ligne', after('- a|', lineStyle('h1')), '# a|');
check('le curseur ne se pose pas avant la puce', show(open('- a|').update({ selection: { anchor: 0 } }).state), '- |a');
check('le curseur saute un trait', show(open('a|\n---\nb').update({ selection: { anchor: 3 } }).state), 'a\n---\n|b');
check('couper du texte à la moitié d’un bloc de code', show(cut(open('a ‹b\n```\nx› y\n```\nz'))), 'a |\n```\n y\n```\nz');
check('couper un bloc entier', show(cut(open('a\n‹```\nx\n```›\nz'))), 'a\n|\nz');
check('couper jusqu’au milieu d’un tableau le laisse entier', cut(at(`abc\n${TABLE}`, 1, 14)).doc.toString(), `a\n${TABLE}`);

const t = readTable(['| a | b\\|c |', '|:--|---|', '| 1 |']);
check('lire un tableau', t, { rows: [['a', 'b|c'], ['1', '']], align: [':--', '---'] });
check('le réécrire', writeTable(t), '| a | b\\|c |\n| :-- | --- |\n| 1 |  |');
check('ligne et colonne de plus', writeTable(addColumn(addRow(t, 1), 0)), '| a |  | b\\|c |\n| :-- | --- | --- |\n| 1 |  |  |\n|  |  |  |');
check('dernière colonne, dernière ligne', [dropColumn({ rows: [['a']], align: ['---'] }, 0), dropRow({ rows: [['a']], align: ['---'] }, 0)], [null, null]);
check('une cellule reste sur sa ligne', writeRow(['a\nb', 'c|d']), '| a b | c\\|d |');

// --- séances tirées au sort ------------------------------------------------
let seed = 11;
const rand = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;

const NOTE = `# Le système

Le **noyau** gère les {{c1::processus::pluriel}} et la *mémoire*.

- un point ==important==
  - avec [un lien](https://exemple.org/a_(b))
- [ ] à faire
1. premier **gras *italique* gras**
2. second

> une citation avec \`du code\`

Rôle du noyau ? :: Partager la **machine**

---

\`\`\`
const a = b ** c;
\`\`\`

| nom | rôle |
|---|---|
| un | **deux** |

Fin.`;

/** Ce que l'œil voit : les lignes de texte, sans les symboles. */
function visible(s: EditorState): string {
  const blocks = s.field(blocksField);
  return s.doc
    .toJSON()
    .map((line, i) => {
      if (!isProse(blocks[i])) return '';
      const at = s.doc.line(i + 1).from;
      const hidden = hiddenIn(s, at);
      let out = '';
      for (let k = blocks[i].prefix; k < line.length; k++) if (!hidden.some((h) => at + k >= h.from && at + k < h.to)) out += line[k];
      return out;
    })
    .join('\n');
}

strict = false; // un accent posé sur un bloc entier est refusé, pas composé
let raw = '';
let moves = 0;
const fixed = NOTE.split('\n').slice(NOTE.split('\n').indexOf('```'), -2).join('\n');
for (let round = 0; round < 150 && !raw; round++) {
  let s = EditorState.create({ doc: NOTE, extensions: core(false) });
  const past: string[] = [];
  for (let step = 0; step < 60 && !raw; step++) {
    // Au-dessus du code et du tableau : eux ne doivent pas bouger du tout.
    const limit = Math.max(1, s.doc.toString().indexOf(fixed) - 2);
    const a = rand(limit);
    const b = rand(4) ? a : Math.min(limit, a + rand(60));
    if (rand(3)) s = s.update({ selection: EditorSelection.range(a, b), userEvent: 'select' }).state;
    const before = s;
    const kind = rand(10);
    if (kind < 3) s = typeIn(s, ['mot', ' ', 'é x'][rand(3)]);
    else if (kind === 3) s = run(s, s.selection.main.empty ? backspace : (x) => (x.dispatch(x.state.update(x.state.replaceSelection(''), { userEvent: 'delete.selection' })), true));
    else if (kind === 4 && s.selection.main.empty) s = run(s, deleteForward);
    else if (kind === 5) s = typeIn(s, '\n');
    else if (kind === 6) s = run(s, format((['strong', 'em', 'mark'] as const)[rand(3)]));
    else if (kind === 7) s = run(s, apply((x, y, f, e, m) => hide(x, y, f, e, nextClozeNumber(s.doc.toString()), m)));
    else if (kind === 8) s = compose(s, '^', ['ê', ''][rand(2)]);
    else s = run(s, lineStyle((['h2', 'bullet', 'number', 'task', 'text'] as const)[rand(5)]));
    moves++;
    past.push(`${kind} ${JSON.stringify([before.selection.main.from, before.selection.main.to])}`);
    if (s.selection.main.from < 0) { raw = `curseur hors du texte : ${past.at(-1)}\n${show(before)}`; break; }
    // Une question jointe à une ligne qui a déjà une carte n'en est plus une : son « :: » redevient du texte.
    const seen = visible(s)
      .split('\n')
      .map((l, i) => (s.doc.line(i + 1).text.includes('{{c') ? l.replaceAll('::', '') : l))
      .join('\n');
    if (/\*|==|\{\{|\}\}|\]\(|`|\S\s::\s|\[\[/.test(seen)) raw = `${past.at(-1)}\n--- avant\n${show(before)}\n--- après\n${show(s)}`;
    else if (!s.doc.toString().includes(fixed)) raw = `le code ou le tableau a bougé : ${past.at(-1)}\n--- avant\n${show(before)}\n--- après\n${show(s)}`;
  }
}
check(`écrire au hasard dans une vraie note (${moves} gestes)`, raw, '');

// --- « [[ » propose les notes : `^` est le curseur ---
function pick(sample: string, title: string): string | null {
  const at = sample.indexOf('^');
  const s = EditorState.create({ doc: sample.replace('^', ''), selection: { anchor: at }, extensions: core(false) });
  const spec = pickNote(s, at, title);
  if (!spec) return null;
  const done = s.update(spec).state;
  return `${done.sliceDoc(0, done.selection.main.head)}^${done.sliceDoc(done.selection.main.head)}`;
}
check('choisir une note ferme le lien', pick('Voir [[gra^', 'Graphes'), 'Voir [[Graphes]]^');
check('… au milieu d’une phrase', pick('Voir [[^ et [[Autre]]', 'Graphes'), 'Voir [[Graphes]]^ et [[Autre]]');
check('… remplace un titre déjà fermé', pick('- [ ] [[Gra^fe]] fin', 'Graphes'), '- [ ] [[Graphes]]^ fin');
check('… garde l’alias', pick('[[Gra^fe|le graphe]]', 'Graphes'), '[[Graphes^|le graphe]]');
check('… un titre avec « $ »', pick('[[^', '5 $& $1'), '[[5 $& $1]]^');
check('rien à proposer hors d’un lien', ['mot^', '[[a]] b^', '`[[a^`', '```\n[[a^\n```', '[[a|b^]]'].map((x) => pick(x, 'X')), [null, null, null, null, null]);

// Dans une case de tableau, sans l'éditeur ; le trait de l'alias y est protégé.
function pickInCell(sample: string, title: string): string | null {
  const at = sample.indexOf('^');
  const text = sample.replace('^', '');
  const edit = fillLink(text, at, title);
  if (!edit) return null;
  const done = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  return `${done.slice(0, edit.caret)}^${done.slice(edit.caret)}`;
}
check('choisir une note dans une case', ['voir [[gra^ et', '[[Gra^fe\\|alias]]', '[[^]]', 'mot^'].map((x) => pickInCell(x, 'Graphes')), ['voir [[Graphes]]^ et', '[[Graphes^\\|alias]]', '[[Graphes]]^', null]);
const some = (): { title: string; place: string }[] => [{ title: 'Graphes [1]', place: 'Maths' }];
check('le titre tapé est proposé s’il n’existe pas', [offers(some, 'gra'), offers(some, 'graphes 1'), offers(some, '')].map((o) => o.map((c) => c.title)), [['Graphes 1', 'gra'], ['Graphes 1'], ['Graphes 1']]);

// Ouvrir une note ne la modifie pas, quoi qu'elle contienne.
check('ouvrir ne change rien', EditorState.create({ doc: NOTE, extensions: [core(true)] }).doc.toString() === NOTE && EditorState.create({ doc: '', extensions: core(true) }).facet(mathOn));

process.exit(ok ? 0 : 1);
