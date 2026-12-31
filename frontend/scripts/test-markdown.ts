import { renderMarkdown, renderMarkdownMath, showRemoteImage } from '../src/lib/editor/markdown.ts';

const src = `# Titre à éàûç

Liste accentuée :
- contrôle d'erreur
- câble
- mémoire

1. premier point
2. deuxième point

\`\`\`c
int main(void) { return 0; }
\`\`\`

Code inline \`SELECT * FROM notes\` et ==surlignage== en **gras**.

Lien [cours](https://example.org) et injection \`<script>alert('xss')</script>\`;
`;

const html = renderMarkdown(src);

console.log(html);
console.log('---');
const checks = [
  ['titre', html.includes('<h1>')],
  ['accents conservés', html.includes('éàûç') && html.includes("d'erreur") && html.includes('câble')],
  ['liste à puces', html.includes('<ul>') && html.includes('<li>')],
  ['liste ordonnée', html.includes('<ol>')],
  ['bloc de code', html.includes('<pre><code') && html.includes('int main(void)')],
  ['code inline', html.includes('<code class="md-inline">SELECT * FROM notes</code>')],
  ['évidence', html.includes('<mark>surlignage</mark>')],
  ['gras', html.includes('<strong>gras</strong>')],
  ['lien sûr', html.includes('href="https://example.org"')],
  ['XSS neutralisé', !/<script/i.test(html) && html.includes('&lt;script&gt;')]
];

const md = renderMarkdown;
const more: [string, boolean][] = [
  ['code non retraité', md('`**x** [a](https://b.c)`') === '<p><code class="md-inline">**x** [a](https://b.c)</code></p>'],
  ['backtick isolé littéral', !md('`a et b').includes('<code')],
  ['gras contenant italique', md('**a *b* c**').includes('<strong>a <em>b</em> c</strong>')],
  ['lien avec parenthèses', md('[a](https://x.com/a_(b))').includes('href="https://x.com/a_(b)"')],
  ['esperluette dans une URL', md('[a](https://x.com/?a=1&b=2)').includes('href="https://x.com/?a=1&amp;b=2"')],
  ['injection par attribut neutralisée', !/onmouseover=[^&]/.test(md('[x](https://a.com/"onmouseover="alert(1))'))],
  ['javascript: refusé', !md('[x](javascript:alert(1))').includes('href')],
  ['liste imbriquée', /<ol>\s*<li>a<ul><li>b<\/li><\/ul><\/li><\/ol>/.test(md('1. a\n   - b'))],
  ['numérotation continue', (md('1. a\n\n2. b').match(/<ol/g) ?? []).length === 1],
  ['départ de liste', md('3. a\n4. b').includes('<ol start="3">')],
  ['tableau', md('| a | b |\n|---|:-:|\n| 1 | 2 |').includes('<th>a</th><th style="text-align:center">b</th>')],
  ['citation multi-lignes', md('> a\n> b').startsWith('<blockquote><p>a<br>b</p></blockquote>')],
  ['citation contenant une liste', md('> - a').includes('<blockquote><ul><li>a</li></ul></blockquote>')],
  ['bloc de code non fermé', md('```\nx').includes('<pre><code>x</code></pre>')],
  ['balise HTML échappée', md('<img src=x onerror=alert(1)>').includes('&lt;img')],
  ['trou de révision', md('Le {{c1::noyau}} gère').includes('<span class="md-cloze" title="Card c1">noyau</span>')],
  ['trou avec indice et gras', md('{{c2::**fork**::appel}}').includes('title="Card c2 — hint: appel"><strong>fork</strong></span>')],
  ['trou non fermé laissé tel quel', !md('{{c1::sans fin').includes('md-cloze')],
  ['trou dans du code ignoré', !md('`{{c1::x}}`').includes('md-cloze')],
  ['pièce jointe', md('![a](attachment:abc-1)').includes('data-attachment="abc-1"')],
  ['image distante : rien chargé sans accord', !md('![a](https://x.com/i.png)').includes('<img') && md('![a](https://x.com/i.png)').includes('data-src="https://x.com/i.png"')],
  ['image distante : pas d\'injection', !/onerror="/.test(md('![" onerror="alert(1)](https://x.com/i.png)')) && !md('![a](https://x.com/"onclick="y)').includes('"onclick="')],
  ['image distante acceptée : affichée', (showRemoteImage('https://ok.com/i.png'), md('![lé"g](https://ok.com/i.png)')).includes('<img class="md-image" src="https://ok.com/i.png" alt="lé&quot;g"')],
  ['lien wiki simple', md('Voir [[Ma note]] ici').includes('<a class="md-wikilink" data-wikilink="Ma note" href="#">Ma note</a>')],
  ['lien wiki avec alias', md('[[Cible|texte affiché]]').includes('data-wikilink="Cible" href="#">texte affiché</a>')],
  ['lien wiki dans du code ignoré', !md('`[[x]]`').includes('md-wikilink')],
  ['lien wiki non fermé laissé tel quel', !md('[[sans fin').includes('md-wikilink')]
];
checks.push(...more);

const katex = { renderToString: (tex: string, o?: Record<string, unknown>) => `<b class="${o?.displayMode ? 'D' : 'I'}">${tex}</b>` };
const math = (src: string): string => renderMarkdownMath(src, katex);
checks.push(
  ['formule dans une phrase', math('Soit $x$ et $y$.') === '<p>Soit <b class="I">x</b> et <b class="I">y</b>.</p>'],
  ['formule dans une liste', math('- a $x$ b\n- c') === '<ul><li>a <b class="I">x</b> b</li><li>c</li></ul>'],
  ['formule dans du gras', math('**a $x*y$ b**') === '<p><strong>a <b class="I">x*y</b> b</strong></p>'],
  ['formule avec une barre dans un tableau', math('| a |\n|---|\n| $|x|$ |').includes('<td><b class="I">|x|</b></td>')],
  ['formule centrée entre deux lignes', math('a\n$$\nx\n$$\nb') === '<p>a</p>\n<p><b class="D">x</b></p>\n<p>b</p>'],
  ['dollars dans du code', math('`$a$` et\n\n```sh\necho $A $B\n```').includes('<code class="md-inline">$a$</code>') && math('```sh\necho $A $B\n```').includes('echo $A $B')],
  ['dollars dans un bloc de code non fermé', math('```\n$a$').includes('$a$')],
  ['formule dans l’adresse d’un lien', math('[a](https://x.com/$b$)').includes('href="https://x.com/$b$"')],
  ['marqueur forgé', math('\uE0007\uE001 $x$') === '<p>7 <b class="I">x</b></p>']
);

let ok = true;
for (const [name, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
