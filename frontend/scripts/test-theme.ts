/**
 * Contrastes des deux thèmes, lus dans app.css : l'encre et le surligneur
 * portent du texte, et le réglage d'accent d'origine suit la version.
 */
import { readFileSync } from 'node:fs';

let failed = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed++;
};

/** Luminance relative d'une couleur oklch (Björn Ottosson, WCAG 2). */
function luminance(L: number, C: number, h: number): number {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ].map((x) => Math.min(1, Math.max(0, x)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
const block = (start: string): string => {
  const at = css.indexOf(start);
  if (at < 0) throw new Error(`bloc introuvable : ${start}`);
  return css.slice(at, css.indexOf('\n}', at));
};
const root = block(':root {');
const themes = {
  clair: block("\n[data-theme='light'] {"),
  sombre: block("\n[data-theme='dark'],\n.ink {"),
  'barre latérale': block("\n[data-theme='dark'],\n.ink {") + block("\n/* La barre latérale garde l'encre")
};

for (const [theme, rules] of Object.entries(themes)) {
  const read = (name: string): number => {
    const all = [...(root + rules).matchAll(new RegExp(`--${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`, 'g'))];
    if (all.length === 0) {
      const alias = (root + rules).match(new RegExp(`--${name}: var\\(--([\\w-]+)\\)`));
      if (alias) return read(alias[1]);
      if (new RegExp(`--${name}: oklch\\(1 0 0\\)`).test(rules)) return 1;
      throw new Error(`--${name} introuvable (${theme})`);
    }
    const [, L, C, h] = all.at(-1)!;
    return luminance(Number(L), Number(C), Number(h));
  };
  const pairs: Array<[string, string, number]> = [
    ['text', theme === 'barre latérale' ? 'sidebar-bg' : 'app-bg', 7],
    ['text-soft', theme === 'barre latérale' ? 'sidebar-bg' : 'app-bg', 4.5],
    ['text-faint', theme === 'barre latérale' ? 'sidebar-bg' : 'app-bg', 4.5],
    ['on-accent', 'accent', 7],
    ['on-accent', 'accent-strong', 7],
    ['accent-text', 'accent-soft', 7],
    ['on-signal', 'signal', 7],
    ['text', 'mark-bg', 4.5],
    ['text', 'selection', 4.5],
    // Le trait sous un mot caché se voit sans lire la couleur.
    ['signal-line', 'app-bg', 3]
  ];
  for (const [over, under, min] of pairs) {
    const [x, y] = [read(over) + 0.05, read(under) + 0.05].sort((a, b) => b - a);
    check(`${theme} : ${over} sur ${under}`, x / y >= min, `${(x / y).toFixed(1)}, minimum ${min}`);
  }
}

if (failed > 0) process.exit(1);
console.log('Contrastes OK');
