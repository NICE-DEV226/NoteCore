/** Every text of the interface exists in French, with the same holes. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { FR } from '../src/lib/fr.ts';
import { resolveLang, tr, trn } from '../src/lib/i18n.ts';

let failed = 0;
const check = (ok: boolean, label: string): void => {
  if (!ok) {
    failed += 1;
    console.error(`✗ ${label}`);
  }
};

const files: string[] = [];
const walk = (dir: string): void => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(svelte|ts)$/.test(name)) files.push(path);
  }
};
walk('src');

const STRING = String.raw`'((?:[^'\\]|\\.)*)'`;
const read = (raw: string): string => raw.replace(/\\(.)/g, (_m, c: string) => (c === 'n' ? '\n' : c));
const used = new Set<string>();
for (const file of files.filter((f) => !f.endsWith('i18n.ts'))) {
  const source = readFileSync(file, 'utf8');
  for (const m of source.matchAll(new RegExp(String.raw`\btr\(\s*${STRING}`, 'g'))) used.add(read(m[1]));
  for (const m of source.matchAll(new RegExp(String.raw`\btrn\([^']*?,\s*${STRING},\s*${STRING}`, 'g'))) used.add(read(m[1])).add(read(m[2]));
}

const holes = (text: string): string => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((h) => h !== 'name' && h !== 'nom').sort().join();
for (const text of used) check(text in FR, `missing in fr.ts: ${text}`);
for (const [en, fr] of Object.entries(FR)) {
  check(used.has(en), `unused in fr.ts: ${en}`);
  check(holes(en) === holes(fr), `different holes: ${en}`);
}

check(resolveLang('system', ['fr-FR', 'en-US']) === 'fr', 'a French computer gets French');
check(resolveLang('system', ['de-DE', 'fr']) === 'fr', 'the next language it speaks');
check(resolveLang('system', ['de-DE']) === 'en', 'English otherwise');
check(resolveLang('en', ['fr-FR']) === 'en', 'the choice wins');
check(tr('Reading {name}', { name: '$& {n}' }) === 'Reading $& {n}', 'a value is never read as a pattern');
check(trn(1, '{n} note', '{n} notes') === '1 note' && trn(0, '{n} note', '{n} notes') === '0 notes', 'English plural');

if (failed > 0) process.exit(1);
console.log(`i18n: ${used.size} texts, all in French`);
