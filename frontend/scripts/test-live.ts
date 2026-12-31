// L'éditeur masque les symboles du Markdown : ce qu'il montre doit être, mot
// pour mot, ce que l'aperçu affiche.
import { renderMarkdown } from '../src/lib/editor/markdown.ts';
import { hiddenRanges, parseInline } from '../src/lib/editor/live/inline.ts';
import { isProse, readBlocks } from '../src/lib/editor/live/blocks.ts';
import * as edit from '../src/lib/editor/live/edit.ts';
import { toggleNthTask } from '../src/lib/utils/tasks.ts';
import { countWords, excerpt, snippetParts } from '../src/lib/utils/format.ts';
import { nextClozeNumber, questionBreak, questionLine } from '../src/lib/utils/cards.ts';

let ok = true;
function check(name: string, got: unknown, want: unknown = true): void {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}${pass ? '' : `\n  reçu    ${JSON.stringify(got)}\n  attendu ${JSON.stringify(want)}`}`);
  if (!pass) ok = false;
}

/** Tirage reproductible : un échec se rejoue à l'identique. */
let seed = 7;
const rand = (n: number): number => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed % n;
};
const PARTS = ['**', '*', '==', '`', '{{c1::', '}}', '::', '[', '](https://a.b)', '![x](attachment:a1)', '[[', ']]', '|', 'mot', 'à', ' ', ' ', 'b', '# ', '- ', '> ', '1. ', '- [ ] '];
const randomLine = (): string => Array.from({ length: 1 + rand(9) }, () => PARTS[rand(PARTS.length)]).join('');

const visible = (line: string): string => {
  const [b] = readBlocks([line]);
  if (!isProse(b)) return '';
  const raw = line.slice(b.prefix);
  // Dans un titre, « :: » n'est qu'un texte pour l'aperçu.
  const gap = b.kind === 'heading' ? null : questionBreak(raw);
  if (gap) return bare(raw.slice(0, gap[0])) + bare(raw.slice(gap[1]));
  return bare(raw);
};
function bare(text: string): string {
  let out = '';
  let at = 0;
  for (const [from, to] of hiddenRanges(parseInline(text))) {
    out += text.slice(at, from);
    at = to;
  }
  return out + text.slice(at);
}
const preview = (line: string): string =>
  renderMarkdown(line)
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
// Aux blancs près : l'aperçu rogne le nom d'un lien, l'éditeur le montre tel quel.
const squeeze = (s: string): string => s.replace(/\s+/g, '');

let different = '';
for (let i = 0; i < 20000 && !different; i++) {
  const line = randomLine();
  if (squeeze(visible(line)) !== squeeze(preview(line))) different = `${JSON.stringify(line)} : ${visible(line)} ≠ ${preview(line)}`;
}
check("l'éditeur montre le même texte que l'aperçu (20 000 lignes tirées au sort)", different, '');

check('une question s’affiche en carte', renderMarkdown('- Un ? :: **Deux**'), '<ul><li><span class="md-card"><span class="md-question">Un ?</span><span class="md-answer"><strong>Deux</strong></span></span></li></ul>');
check('gras et italique mêlés', visible('***x*** et **a *b* c**'), 'x et a b c');
check("l'indice d'un trou reste caché", visible('un {{c12::mot::indice}} ici'), 'un mot ici');
check('le code garde ses étoiles', visible('`**x**`'), '**x**');
check('un lien vers une note montre son nom', visible('[[Cible|nom]] et [[Cible]]'), 'nom et Cible');
check('une formule est laissée entière', parseInline('$a*b*c$ *d*', true).map((s) => s.type), ['math', 'em']);

const kinds = (text: string, math = false) => readBlocks(text.split('\n'), math).map((b) => b.kind).join(' ');
check('un bloc de code va jusqu’à sa fin', kinds('```js\n# a\n```\n# b'), 'fence code fence-end heading');
check('un bloc de code sans fin va jusqu’au bout', kinds('```\n# a\n- b'), 'fence code code');
check('un tableau s’arrête à la ligne vide', kinds('| a | b |\n|---|---|\n| 1 | 2 |\n\nfin'), 'table table table text text');
check('une formule sur plusieurs lignes', kinds('$$\na\n$$\nb', true), 'math math math text');
check('case à cocher dans une citation', readBlocks(['> - [x] fait']).map((b) => [b.quote, b.done, b.prefix]), [[1, true, 8]]);

// --- écrire sans voir les symboles -----------------------------------------
// « | » est le curseur ; « [ » et « ] » n'existent pas ici, « ‹ » et « › » bornent la sélection.

/** Chaque lettre visible, avec ses mises en forme. */
function letters(text: string): { ch: string; types: string; at: number }[] {
  const blocks = readBlocks(text.split('\n'));
  const spans = edit.spansOf(text, blocks);
  const hidden = hiddenRanges(spans);
  const out: { ch: string; types: string; at: number }[] = [];
  let start = 0;
  text.split('\n').forEach((line, i) => {
    for (let at = start + blocks[i].prefix; at <= start + line.length; at++) {
      if (at === start + line.length && i === blocks.length - 1) break;
      if (hidden.some(([a, b]) => at >= a && at < b)) continue;
      const types = spans.filter((s) => at >= s.openTo && at < s.closeFrom).map((s) => s.type).sort();
      out.push({ ch: text[at] ?? '\n', types: [...new Set(types)].join('+'), at });
    }
    start += line.length + 1;
  });
  return out;
}
const read = (text: string): string => letters(text).map((l) => l.ch).join('');

/** Un texte bien formé, tiré au sort. */
function phrase(depth = 0, used: string[] = []): string {
  const words = Array.from({ length: 1 + rand(3) }, () => {
    const word = ['mot', 'le', 'é', 'fin', 'a'][rand(5)];
    if (depth > 2) return word;
    const kinds = [['**', '**'], ['*', '*'], ['==', '=='], ['{{c1::', '}}'], ['{{c2::', '::aide}}'], ['[', '](https://a.b/x)'], ['[[Note|', ']]'], ['`', '`']].filter(
      ([k]) => !used.includes(k) && !(used.includes('[') && k === '[[Note|') && !(used.includes('[[Note|') && k === '[') && !(k.startsWith('{{') && used.some((u) => u.startsWith('{{')))
    );
    const [open, close] = kinds[rand(kinds.length)] ?? ['', ''];
    if (!open || rand(2)) return word;
    return open + (open === '`' ? word : phrase(depth + 1, [...used, open])) + close;
  });
  return words.join(rand(4) ? ' ' : '');
}

let broken = '';
let tried = 0;
for (let i = 0; i < 12000 && !broken; i++) {
  const text = phrase();
  const before = letters(text);
  const from = rand(text.length + 1);
  const to = rand(3) ? from : Math.min(text.length, from + rand(12));
  const insert = ['', 'x', ' ', 'mot ', 'x\ny', '\n'][rand(6)];
  if (from === to && !insert) continue;
  tried++;
  const blocks = readBlocks([text]);
  const done = edit.replaceText(text, edit.spansOf(text, blocks), from, to, insert);
  const kept = before.filter((l) => l.at < from || l.at >= to);
  const want = [...before.filter((l) => l.at < from).map((l) => l.ch), ...insert, ...before.filter((l) => l.at >= to).map((l) => l.ch)].join('');
  const got = letters(done.text);
  const seen = got.map((l) => l.ch).join('');
  // Les lettres qui restent gardent leurs mises en forme (un blanc au bord peut perdre la sienne).
  const rest = [...got];
  const at = before.filter((l) => l.at < from).length;
  rest.splice(at, insert.length);
  const same = rest.length === kept.length && rest.every((l, k) => l.types === kept[k].types || l.ch.trim() === '');
  if (seen !== want || !same) broken = `${JSON.stringify(text)} [${from},${to}) + ${JSON.stringify(insert)} → ${JSON.stringify(done.text)}`;
}
check(`aucune frappe ne fait apparaître un symbole (${tried} essais)`, broken, '');

/** Applique `act` au texte où « ‹…› » marque la sélection (ou « | » le curseur), et rend le même dessin. */
function draw(sample: string, act: (text: string, blocks: ReturnType<typeof readBlocks>, from: number, to: number) => edit.Edited | null): string {
  const text = sample.replace(/[‹›|]/g, '');
  const caret = sample.indexOf('|');
  const from = caret >= 0 ? caret : sample.indexOf('‹');
  const to = caret >= 0 ? caret : sample.indexOf('›') - 1;
  const done = act(text, readBlocks(text.split('\n')), from, to);
  if (!done) return 'rien';
  const { text: t, from: a, to: b } = done;
  return a === b ? `${t.slice(0, a)}|${t.slice(a)}` : `${t.slice(0, a)}‹${t.slice(a, b)}›${t.slice(b)}`;
}
/** Tape chaque caractère l'un après l'autre, comme au clavier ; « ⌫ » efface. */
const type = (sample: string, keys: string, typing: edit.Typing | null = null): string =>
  draw(sample, (text, _b, from) => {
    let now: edit.Edited = { text, from, to: from, typing };
    for (const key of keys) {
      const blocks = readBlocks(now.text.split('\n'));
      const spans = edit.spansOf(now.text, blocks);
      now = edit.replaceText(now.text, spans, key === '⌫' ? now.from - 1 : now.from, now.from, key === '⌫' ? '' : key, now.typing);
    }
    return now;
  });

check('une espace en fin de gras ne le casse pas, et la suite reste en gras', type('**gras|**', ' et la suite'), '**gras et la suite|**');
check('deux espaces puis un mot', type('**gras|**', '  x'), '**gras  x|**');
check("l'espace seule sort du gras", type('**gras|**', ' '), '**gras** |');
check('revenir sur cette espace ramène dans le gras', type('**gras|**', ' ⌫x'), '**grasx|**');
check('gras et italique refermés ensemble', type('***gras|***', ' x'), '***gras x|***');
check('« Gras » puis la frappe', type('un |', 'mot', { next: ['strong'] }), 'un **mot|**');
check('vider un passage enlève ses symboles', type('a **b|** c', '⌫'), 'a | c');
check('une carte garde ses espaces', type('{{c1::un|}}', ' mot'), '{{c1::un mot|}}');
check('Entrée au milieu du gras', draw('**ab|cd**', (t, b, f, e) => edit.replaceText(t, edit.spansOf(t, b), f, e, '\n')), '**ab**\n**|cd**');

const strong = (t: string, b: ReturnType<typeof readBlocks>, f: number, e: number) => edit.toggleType(t, b, f, e, 'strong');
check('mettre en gras', draw('un ‹mot› ici', strong), 'un **‹mot›** ici');
check('enlever le gras', draw('un **‹mot›** ici', strong), 'un ‹mot› ici');
check('symboles compris dans la sélection', draw('un ‹**mot**› ici', strong), 'un ‹mot› ici');
check('les blancs du bord restent dehors', draw('un‹ mot ›ici', strong), 'un **‹mot›** ici');
check('enlever le gras d’un seul mot', draw('**un ‹deux› trois**', strong), '**un** ‹deux› **trois**');
check('étendre un gras voisin', draw('**un ‹de**ux›', strong), '**un ‹deux›**');
check('le mot sous le curseur', draw('un m|ot', strong), 'un **m|ot**');
check('sortir du gras', draw('**mot|**', strong), '**mot**|');
check('plusieurs lignes, sans toucher aux puces', draw('- ‹un\n- deux›', strong), '- **‹un**\n- **deux›**');
check('un bloc de code est laissé', draw('```\n‹x›\n```', strong), '```\n‹x›\n```');

const card = (n: number) => (t: string, b: ReturnType<typeof readBlocks>, f: number, e: number) => edit.hide(t, b, f, e, n);
check('cacher un mot', draw('Le ‹noyau› gère', card(1)), 'Le {{c1::‹noyau›}} gère');
check('cacher un mot en gras', draw('Le **‹noyau›** gère', card(2)), 'Le **{{c2::‹noyau›}}** gère');
check('cacher à cheval sur du gras', read(draw('**un ‹deux** trois› x', card(1)).replace(/[‹›]/g, '')), 'un deux trois x');
check('un mot déjà caché le reste', draw('{{c1::‹noyau›}}', card(2)), 'rien');
check('rien à cacher', draw('un | mot', card(1)), 'rien');
check('un lien', draw('voir ‹la page›', (t, b, f, e) => edit.linkTo(t, b, f, e, { url: 'https://a.b/x_(y)' })), 'voir [‹la page›](https://a.b/x_%28y%29)');
check('un lien vers une note', draw('voir ‹la page›', (t, b, f, e) => edit.linkTo(t, b, f, e, { note: 'Cours' })), 'voir [[Cours|‹la page›]]');
check('effacer la mise en forme garde la carte', draw('‹**un** ==deux== {{c1::*trois*}}›', edit.clearTypes), '‹un deux {{c1::trois›}}');

let toggles = '';
for (let i = 0; i < 6000 && !toggles; i++) {
  const text = phrase();
  const from = rand(text.length + 1);
  const to = from + rand(text.length - from + 1);
  const blocks = readBlocks([text]);
  const kind = (['strong', 'em', 'mark', 'cloze'] as const)[rand(4)];
  const was = edit.activeTypes(text, blocks, from, to).has(kind);
  const done = kind === 'cloze' ? edit.hide(text, blocks, from, to, 9) : edit.toggleType(text, blocks, from, to, kind);
  if (!done || done.typing) continue;
  const label = `${kind} ${JSON.stringify(text)} [${from},${to}) → ${JSON.stringify(done.text)}`;
  if (read(done.text) !== read(text)) toggles = `texte changé : ${label}`;
  else if (from !== to && kind !== 'cloze' && done.text !== text && edit.activeTypes(done.text, readBlocks([done.text]), done.from, done.to).has(kind) === was)
    toggles = `sans effet : ${label}`;
}
check('mettre en forme ne change jamais les mots (6 000 essais)', toggles, '');

const style = (s: edit.LineStyle) => (t: string, b: ReturnType<typeof readBlocks>, f: number, e: number) => edit.setLineStyle(t, b, f, e, s);
check('puce devenue titre', draw('- un| mot', style('h2')), '## un| mot');
check('titre retiré', draw('# un| mot', style('h1')), 'un| mot');
check('liste numérotée dans l’ordre', draw('‹un\n\ndeux›', style('number')), '1. ‹un\n\n2. deux›');
check('le retrait d’une puce est gardé', draw('  - |x', style('task')), '  - [ ] |x');
check('Entrée poursuit la liste', ['- a', '  2. b', '- [x] c', '> d', '> - e'].map(edit.nextPrefix), ['- ', '  3. ', '- [ ] ', '> ', '> - ']);
check('les numéros suivants se décalent', edit.renumber(['1. a', '2. b', '  - x', '2. c', '3. d', 'fin'], 1).map((r) => r.text), ['3. c', '4. d']);

check('question et réponse', questionLine(' Capitale\nde l’Italie ? ', 'Rome'), 'Capitale de l’Italie ? :: Rome');
check('une réponse vide ne fait pas de carte', questionLine('x', ' '), null);
check('un « :: » dans du code n’est pas un séparateur', questionBreak('`a :: b` et c'), null);
check('… et n’empêche pas la carte', questionBreak('`a :: b` ? :: c'), [10, 14]);
check('numéro de carte libre', nextClozeNumber('{{c1::a}} {{c4::b}}'), 5);

const TASKS = '- [ ] un\n```\n- [ ] code\n```\n> - [x] deux';
check('cocher la bonne case dans l’aperçu', [toggleNthTask(TASKS, 0), toggleNthTask(TASKS, 1), toggleNthTask(TASKS, 2)], [TASKS.replace('[ ] un', '[x] un'), TASKS.replace('[x] deux', '[ ] deux'), null]);

check('extrait dans la liste : aucun symbole', excerpt('# Titre\n- **un** {{c1::deux::aide}}\nQ ? :: R\n```\ncode\n```\n| a | b |\n|---|---|\n| *c* | 5 = 5 |'), 'un deux Q ? R a b c 5 = 5');
check('extrait d’une note qui n’a que des titres', excerpt('# Un\n## **Deux**'), 'Un Deux');
check('extrait de recherche', snippetParts('le {{c1::\x02noyau\x03::aide}} et **ceci** :: cela').map((p) => p.text).join(''), 'le noyau et ceci cela');
check('extrait trop long : le terme reste surligné', snippetParts(`\x02noyau\x03 ${'mot '.repeat(20)}`, 12), [{ text: 'noyau', hit: true }, { text: ' mot mo…', hit: false }]);
check('des guillemets ne sont pas un résultat', snippetParts('un « mot » et \x02noyau\x03').filter((p) => p.hit).map((p) => p.text), ['noyau']);
check('extrait de recherche : ni case, ni lien, ni tableau', snippetParts('- [ ] pain\n1. lait\n| A | B |\n|---|:-:|\n| [[\x02NoteCore\x03]] | git --all |').map((p) => p.text).join(''), 'pain lait A B NoteCore git --all');
check('extrait de recherche : un lien se lit par son nom', snippetParts('…plan.pdf](attachment:77) voir [\x02zebra\x03.txt](attachment:01a2-b3) et ![carte](attachment:9) puis [cours](https://exem…').map((p) => p.text).join(''), '…plan.pdf voir zebra.txt et carte puis cours');
check('extrait de recherche : un lien coupé dans son nom', snippetParts('Dépôts : [NICE/\x02NoteCore\x03…').map((p) => p.text).join(''), 'Dépôts : NICE/NoteCore…');
check('nombre de mots', countWords('- [ ] un mot ::  deux\n| a | b |\n---'), 5);

process.exit(ok ? 0 : 1);
