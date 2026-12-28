// La page « Tâches » lit les cases à cocher telles que l'éditeur les montre.
import { readTasks, toggleTask } from '../src/lib/utils/tasks.ts';

let ok = true;
function check(name: string, got: unknown, want: unknown): void {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}${pass ? '' : `\n  reçu    ${JSON.stringify(got)}\n  attendu ${JSON.stringify(want)}`}`);
  if (!pass) ok = false;
}

const NOTE = '# Projet\n- [ ] Écrire **le plan**\n  - [x] sous-tâche\n- puce\n- [ ] \n```\n- [ ] dans du code\n```\n1. [X] numérotée\n> - [ ] citée\nTexte [ ] libre';
const tasks = readTasks(NOTE);

check('texte sans symboles, code et cases vides ignorés', tasks.map((t) => [t.text, t.done, t.depth]), [
  ['Écrire le plan', false, 0],
  ['sous-tâche', true, 1],
  ['numérotée', true, 0],
  ['citée', false, 0]
]);
check('la position mène au texte', tasks.map((t) => NOTE.slice(t.at, t.at + 4)), ['Écri', 'sous', 'numé', 'cité']);
check('cocher ne change que sa ligne', toggleTask(NOTE, tasks[0].line), NOTE.replace('- [ ] Écrire', '- [x] Écrire'));
check('décocher', toggleTask(NOTE, tasks[2].line), NOTE.replace('[X] num', '[ ] num'));
check('ligne qui n’est plus une tâche', [toggleTask(NOTE, 0), toggleTask(NOTE, 6), toggleTask(NOTE, 99)], [null, null, null]);
check('note sans tâche', readTasks('a\n- b'), []);

process.exit(ok ? 0 : 1);
