/**
 * Vérifie les huit couleurs de matière de app.css : texte lisible sur chaque
 * couverture, et couvertures distinctes deux à deux, y compris avec un
 * daltonisme (matrices de Machado et al., 2009, sévérité maximale).
 */
import { readFileSync } from 'node:fs';
import { COVERS } from '../src/lib/utils/covers.ts';

type V3 = [number, number, number];
let failed = 0;
const check = (name: string, ok: boolean, detail: string): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} (${detail})`);
  if (!ok) failed++;
};

/** oklch → RVB linéaire (Björn Ottosson). */
function linear([L, C, h]: V3): V3 {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ];
}
const clamp = (c: V3): V3 => c.map((x) => Math.min(1, Math.max(0, x))) as V3;

function oklab([r, g, b]: V3): V3 {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}

const VISIONS: Record<string, number[]> = {
  'vision normale': [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopie: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutéranopie: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopie: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039]
};
const seenAs = (m: number[], c: V3): V3 =>
  clamp([0, 1, 2].map((i) => m[3 * i] * c[0] + m[3 * i + 1] * c[1] + m[3 * i + 2] * c[2]) as V3);

const luminance = ([r, g, b]: V3): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function contrast(a: V3, b: V3): number {
  const [x, y] = [luminance(a) + 0.05, luminance(b) + 0.05];
  return Math.max(x, y) / Math.min(x, y);
}

const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
const read = (cover: string, name: string): V3 => {
  const found = css.match(new RegExp(`\\[data-cover='${cover}'\\][^}]*--${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`));
  if (!found) throw new Error(`couleur « ${cover} » introuvable dans app.css (--${name})`);
  return [Number(found[1]), Number(found[2]), Number(found[3])];
};

const colors = COVERS.map((name) => ({ name, rgb: clamp(linear(read(name, 'cover'))) }));
for (const { name, rgb } of colors) {
  const c = contrast(rgb, clamp(linear(read(name, 'on-cover'))));
  check(`texte lisible sur ${name}`, c >= 4.5, `contraste ${c.toFixed(1)}, minimum 4.5`);
}
for (const [vision, m] of Object.entries(VISIONS)) {
  let min = Infinity;
  let pair = '';
  for (let i = 0; i < colors.length; i++) {
    for (let j = i + 1; j < colors.length; j++) {
      const [a, b] = [oklab(seenAs(m, colors[i].rgb)), oklab(seenAs(m, colors[j].rgb))];
      const d = 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (d < min) [min, pair] = [d, `${colors[i].name} et ${colors[j].name}`];
    }
  }
  check(`couvertures distinctes, ${vision}`, min >= 6, `écart le plus faible ${min.toFixed(1)} entre ${pair}, minimum 6`);
}
if (failed > 0) process.exit(1);
