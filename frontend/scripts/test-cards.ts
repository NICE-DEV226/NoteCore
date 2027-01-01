// The list of cards corrects and removes them in the text of their note.
import { cardPlace, correctQuestion, removeCard } from '../src/lib/utils/cards.ts';

let ok = true;
function check(name: string, got: unknown, want: unknown): void {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}${pass ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
  if (!pass) ok = false;
}
const qa = (front: string, line: number) => ({ kind: 'qa' as const, key: 'q:x', front, lines: [line] });
const cloze = (key: string, ...lines: number[]) => ({ kind: 'cloze' as const, key, front: '', lines });

const NOTE = '# Ports\n- HTTPS ?  ::  442\n> 1. SSH? :: 22\nThe {{c1::kernel::core}} runs {{c2::processes}}, see `{{c1::x}}`.\n{{c1::It}} stays.';

check('correct: the list mark stays', correctQuestion(NOTE, qa('HTTPS ?', 1), 'Port of HTTPS?', '443')?.split('\n')[1], '- Port of HTTPS? :: 443');
check('correct: inside a quote', correctQuestion(NOTE, qa('SSH?', 2), 'SSH?', 'port 22')?.split('\n')[2], '> 1. SSH? :: port 22');
check('correct: nothing else changes', correctQuestion(NOTE, qa('SSH?', 2), 'SSH?', '22'), NOTE);
check('correct: Windows line ending', correctQuestion('A :: b\r\nend', qa('A', 0), 'A', 'c'), 'A :: c\r\nend');
check('correct: an empty side is refused', [correctQuestion(NOTE, qa('SSH?', 2), ' ', '22'), correctQuestion(NOTE, qa('SSH?', 2), 'SSH?', '')], [null, null]);
check('correct: the note has changed', [correctQuestion(NOTE, qa('SSH?', 1), 'a', 'b'), correctQuestion(NOTE, qa('SSH?', 99), 'a', 'b')], [null, null]);

check('remove: a question and its answer', removeCard(NOTE, qa('SSH?', 2)), NOTE.split('\n').filter((_l, i) => i !== 2).join('\n'));
check('remove: hidden words become words, on every line, not in code', removeCard(NOTE, cloze('c1', 3, 4))?.split('\n').slice(3), [
  'The kernel runs {{c2::processes}}, see `{{c1::x}}`.',
  'It stays.'
]);
check('remove: c1 is not c12', removeCard('{{c12::a}} {{c1::b}}', cloze('c1', 0)), '{{c12::a}} b');
check('remove: the note has changed', [removeCard(NOTE, qa('SSH?', 1)), removeCard(NOTE, cloze('c3', 3)), removeCard(NOTE, cloze('c1', 99))], [null, null, null]);

check('place of a card', NOTE.slice(cardPlace(NOTE, qa('SSH?', 2))).startsWith('> 1. SSH?'), true);

if (!ok) process.exit(1);
