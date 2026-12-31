import { countTags, sameTag } from '../src/lib/tags.ts';

const checks: [string, boolean][] = [
  ['compter sans les majuscules', JSON.stringify(countTags([{ tags: ['SQL', 'db'] }, { tags: ['sql'] }, {}])) === '[{"tag":"SQL","count":2},{"tag":"db","count":1}]'],
  ['comparer sans les majuscules', sameTag('Étude', 'étude') && !sameTag('cell', 'cells')]
];

const failed = checks.filter(([, ok]) => !ok);
for (const [label] of failed) console.error(`✗ ${label}`);
if (failed.length) process.exit(1);
console.log(`✓ tags : ${checks.length} vérifications`);
