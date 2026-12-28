import { parseOutline, serializeOutline } from '../src/lib/editor/outline.ts';

let id = 0;
const roundTrip = (text: string) => serializeOutline(parseOutline(text, () => ++id));

const checks: [string, boolean][] = [
  ['un plan reste identique', roundTrip('- a\n  - b\n- c') === '- a\n  - b\n- c'],
  ['fins de ligne Windows : aucune ligne perdue', roundTrip('- a\r\n  - b\r\n- c') === '- a\n  - b\n- c'],
  ['puce vide sans espace final', roundTrip('- a\n-') === '- a\n- ']
];

let ok = true;
for (const [name, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
