import { isOutline, parseOutline, serializeOutline } from '../src/lib/editor/outline.ts';

let id = 0;
const roundTrip = (text: string) => serializeOutline(parseOutline(text, () => ++id));

const checks: [string, boolean][] = [
  ['un plan reste identique', roundTrip('- a\n  - b\n- c') === '- a\n  - b\n- c'],
  ['fins de ligne Windows : aucune ligne perdue', roundTrip('- a\r\n  - b\r\n- c') === '- a\n  - b\n- c'],
  ['puce vide sans espace final', roundTrip('- a\n-') === '- a\n- '],
  ['retour chariot seul : aucune ligne perdue', roundTrip('- a\r- b') === '- a\n- b'],
  ['séparateur Unicode (texte collé) conservé', roundTrip('- a\u2028b') === '- a\u2028b'],
  ['plan reconnu', isOutline('- a\n  - [ ] b\n- c\n')],
  ['plan reconnu : *, +, tabulations, vide', isOutline('* a\n\t+ b') && isOutline('') && isOutline('- a\n- ')],
  ['titre refusé', !isOutline('# Cours\n- a')],
  ['tableau refusé', !isOutline('| a | b |\n|---|---|')],
  ['bloc de code refusé', !isOutline('```py\n    return 1\n```')],
  ['liste numérotée refusée', !isOutline('1. premier\n2. second')],
  ['paragraphe refusé', !isOutline('du texte libre')],
  ['ligne vide entre deux puces refusée', !isOutline('- a\n\n- b')]
];

let ok = true;
for (const [name, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
