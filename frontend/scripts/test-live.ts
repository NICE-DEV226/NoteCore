// L'éditeur masque les symboles du Markdown : ce qu'il montre doit être, mot
// pour mot, ce que l'aperçu affiche.
import { renderMarkdown } from '../src/lib/editor/markdown.ts';
import { hiddenRanges, parseInline } from '../src/lib/editor/live/inline.ts';
import { isProse, readBlocks } from '../src/lib/editor/live/blocks.ts';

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
  const text = line.slice(b.prefix);
  let out = '';
  let at = 0;
  for (const [from, to] of hiddenRanges(parseInline(text))) {
    out += text.slice(at, from);
    at = to;
  }
  return out + text.slice(at);
};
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

process.exit(ok ? 0 : 1);
