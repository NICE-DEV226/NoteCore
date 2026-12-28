import { SaveQueue, type QueueState } from '../src/lib/stores/saveQueue.ts';

type Patch = { content?: string; isPinned?: boolean };

/** Fausse base : `down` simule un backend qui refuse les écritures. */
function setup(delayMs = 5, maxWaitMs = 10_000) {
  const env = {
    db: new Map<string, Patch>(),
    states: [] as QueueState[],
    superseded: [] as boolean[],
    down: false,
    latencyMs: 0
  };
  const queue = new SaveQueue<Patch, Patch>({
    delayMs,
    maxWaitMs,
    write: async (id, patch) => {
      await sleep(env.latencyMs);
      if (env.down) throw new Error('base indisponible');
      const next = { ...env.db.get(id), ...patch };
      env.db.set(id, next);
      return next;
    },
    onSaved: (_id, _result, superseded) => env.superseded.push(superseded),
    onState: (state) => env.states.push(state)
  });
  return { env, queue };
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const checks: [string, boolean][] = [];

{
  const { env, queue } = setup();
  env.down = true;
  queue.schedule('a', { content: 'texte de A' });
  const written = await queue.flush();
  checks.push(['échec signalé', !written && env.states.at(-1) === 'error']);
  env.down = false;
  queue.schedule('b', { content: 'texte de B' });
  await queue.flush();
  checks.push(['échec sur A, saisie dans B : A est écrite', env.db.get('a')?.content === 'texte de A']);
  checks.push(['tout est écrit : enregistré', env.states.at(-1) === 'saved' && !queue.hasPending]);
}
{
  const { env, queue } = setup();
  env.down = true;
  queue.schedule('a', { content: 'texte' });
  await queue.flush();
  env.down = false;
  queue.schedule('a', { isPinned: true });
  await queue.flush();
  checks.push(['échec puis épinglage : le texte survit', env.db.get('a')?.content === 'texte' && env.db.get('a')?.isPinned === true]);
}
{
  const { env, queue } = setup(1000);
  env.latencyMs = 10;
  queue.schedule('a', { content: 'v1' });
  const first = queue.flush();
  await sleep(3);
  queue.schedule('a', { content: 'v2' });
  await first;
  checks.push(['saisie pendant une écriture : conservée', env.superseded[0] === true && queue.pendingFor('a')?.content === 'v2']);
  checks.push(['… et pas annoncée comme enregistrée', env.states.at(-1) === 'dirty']);
  await queue.flush();
  checks.push(['… puis écrite', env.db.get('a')?.content === 'v2']);
}
{
  const { env, queue } = setup();
  queue.schedule('a', { content: 'auto' });
  await sleep(30);
  checks.push(['écriture après le délai', env.db.get('a')?.content === 'auto']);
}
{
  const { env, queue } = setup(50, 100);
  for (let i = 0; i < 20; i++) {
    queue.schedule('a', { content: `frappe ${i}` });
    await sleep(10); // jamais 50 ms de pause
  }
  checks.push(['saisie continue : écrite sans attendre une pause', env.db.has('a')]);
  await queue.flush();
}
{
  const { env, queue } = setup();
  env.down = true;
  queue.schedule('a', { content: 'x' });
  await queue.flush();
  queue.discard('a');
  checks.push(['note supprimée : la file se vide', await queue.flush()]);
  checks.push(['… et l\'erreur disparaît', env.states.at(-1) === 'saved']);
}

let ok = true;
for (const [name, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
