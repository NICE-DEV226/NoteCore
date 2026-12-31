import { cleanTag, countTags, offerTags } from '../src/lib/tags.ts';

const all = [
  { tag: 'cell', count: 4 },
  { tag: 'cellular', count: 9 },
  { tag: 'plant cells', count: 2 },
  { tag: 'excellent', count: 20 },
  { tag: 'étude', count: 1 },
  { tag: 'SQL', count: 3 }
];
const names = (query: string, has: string[] = []): string => {
  const { offers, at } = offerTags(all, query, has);
  return offers.map((o, i) => `${i === at ? '>' : ''}${o.tag}${o.fresh ? '+' : ''}`).join(' ');
};

const checks: [string, boolean][] = [
  ['nettoyer', cleanTag(' ##Cell   Biology ') === 'cell biology' && cleanTag('c#') === 'c#' && cleanTag(' # ') === ''],
  ['compter sans les majuscules', JSON.stringify(countTags([{ tags: ['SQL', 'db'] }, { tags: ['sql'] }, {}])) === '[{"tag":"SQL","count":2},{"tag":"db","count":1}]'],
  ['débuts d’abord, puis mots, puis milieu ; le nouveau nom à la fin', names('cel') === '>cellular cell plant cells excellent cel+'],
  ['le nom exact passe devant', names('cell') === '>cell cellular plant cells excellent'],
  ['avec un dièse', names('#cell') === names('cell')],
  ['sans accent', names('etu') === '>étude etu+'],
  ['majuscules : pas de doublon', names('sql') === '>SQL'],
  ['trouvé au milieu seulement : on crée', names('excel') === '>excellent excel+' && names('xcel') === 'excellent >xcel+'],
  ['rien de proche : on crée', names('history') === '>history+'],
  ['champ vide : les plus utilisées, aucune choisie', names('') === 'excellent cellular cell SQL plant cells étude'],
  ['déjà sur la note', names('cell', ['cell']) === '>cellular plant cells excellent'],
  ['seule, et déjà sur la note', names('sql', ['sql']) === ''],
  ['six au plus, sans compter la création', offerTags(Array.from({ length: 20 }, (_, i) => ({ tag: `t${i}`, count: i })), 't', []).offers.length === 7]
];

const failed = checks.filter(([, ok]) => !ok);
for (const [label] of failed) console.error(`✗ ${label}`);
if (failed.length) process.exit(1);
console.log(`✓ tags : ${checks.length} vérifications`);
