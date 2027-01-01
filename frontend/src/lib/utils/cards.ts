/** Aides d'écriture des cartes de révision (syntaxe : voir ADR-007). */
import type { CardEntry } from '../api/types.ts';

const CLOZE_RE = /\{\{c(\d{1,2})::(.+?)(?:::(.+?))?\}\}/g;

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

/** What the list knows of a card: enough to find it again in the text of its note. */
type Placed = Pick<CardEntry, 'kind' | 'key' | 'front' | 'lines'>;

/** Start of the question in its line, or -1 if this line is no longer that card. */
function questionStart(line: string | undefined, question: string): number {
  const gap = line === undefined ? null : questionBreak(line);
  const start = gap ? gap[0] - question.length : -1;
  return start >= 0 && line!.startsWith(question, start) ? start : -1;
}

/** The note with this question corrected; `null` if the note has changed or if a side is empty. */
export function correctQuestion(content: string, card: Placed, question: string, answer: string): string | null {
  const lines = content.split('\n');
  const at = card.lines[0];
  const start = questionStart(lines[at], card.front);
  const text = questionLine(question, answer);
  if (start < 0 || !text) return null;
  // The list mark before the question stays, and so does a Windows line ending.
  lines[at] = lines[at].slice(0, start) + text + (lines[at].endsWith('\r') ? '\r' : '');
  return lines.join('\n');
}

/**
 * The note without this card: a question goes away with its answer, a hidden
 * word becomes an ordinary word again. `null` if the note has changed.
 */
export function removeCard(content: string, card: Placed): string | null {
  const lines = content.split('\n');
  if (card.kind === 'qa') {
    if (questionStart(lines[card.lines[0]], card.front) < 0) return null;
    lines.splice(card.lines[0], 1);
    return lines.join('\n');
  }
  for (const at of card.lines) {
    if (lines[at] === undefined) return null;
    const open = `{{${card.key}::`;
    const masked = maskCode(lines[at]);
    let found = false;
    lines[at] = lines[at].replace(CLOZE_RE, (whole, _n, answer: string, _hint, offset: number) => {
      if (!masked.startsWith(open, offset)) return whole;
      found = true;
      return answer.trim();
    });
    if (!found) return null;
  }
  return lines.join('\n');
}

/** Where the card starts in the note, to put the caret there. */
export function cardPlace(content: string, card: Placed): number {
  const before = content.split('\n').slice(0, card.lines[0]);
  return before.reduce((sum, line) => sum + line.length + 1, 0);
}
