// Les erreurs du backend gardent leur raison en arrivant dans l'interface.
import { withErrors } from '../src/lib/api/transport.ts';

let ok = true;
function check(name: string, pass: boolean): void {
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}`);
  if (!pass) ok = false;
}

const kept = new TypeError('kept');
const svc = withErrors({
  Add: async (a, b) => (a as number) + (b as number),
  Refuse: () => Promise.reject('wrong password'),
  Break: () => Promise.reject(kept)
});
const caught = (p: Promise<unknown>): Promise<unknown> => p.then(() => null, (err: unknown) => err);

check('réponse et arguments transmis', (await svc.Add(2, 3)) === 5);
const refused = await caught(svc.Refuse());
check('texte rejeté : devient une erreur', refused instanceof Error && refused.message === 'wrong password');
check('erreur rejetée : inchangée', (await caught(svc.Break())) === kept);
process.exit(ok ? 0 : 1);
