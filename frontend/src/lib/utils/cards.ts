/** Aides d'écriture des cartes de révision (syntaxe : voir ADR-007). */

/** Plus petit numéro de trou libre : « {{c1::…}} », « {{c2::…}} »… */
export function nextClozeNumber(content: string): number {
  let max = 0;
  for (const m of content.matchAll(/\{\{c(\d{1,2})::/g)) max = Math.max(max, Number(m[1]));
  return max + 1;
}

/** Le code en ligne ne compte pas ; les positions ne bougent pas. */
const maskCode = (text: string): string => text.replace(/`[^`\n]*`/g, (m) => 'x'.repeat(m.length));

/**
 * Place du « :: » d'une ligne « Question :: Réponse », blancs compris, ou
 * `null` si la ligne n'est pas une carte. Mêmes règles que le backend.
 * `open` accepte une réponse encore vide : la carte est en cours d'écriture.
 */
export function questionBreak(text: string, open = false): [number, number] | null {
  const masked = maskCode(text);
  if (masked.includes('{{') && text.includes('}}')) return null;
  const m = (open ? /(?<=\S)[ \t]+::(?:[ \t]+)/ : /(?<=\S)[ \t]+::[ \t]+(?=\S)/).exec(masked);
  return m ? [m.index, m.index + m[0].length] : null;
}

/** La ligne d'une carte, ou `null` si le texte saisi ne peut pas en faire une. */
export function questionLine(question: string, answer: string): string | null {
  const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();
  const q = flat(question).replaceAll(' :: ', ' : ');
  const line = `${q} :: ${flat(answer)}`;
  return q && flat(answer) && questionBreak(line)?.[0] === q.length ? line : null;
}
