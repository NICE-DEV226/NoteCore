/**
 * Écrire sans voir les symboles : ils ne doivent donc jamais se retrouver
 * orphelins. Chaque frappe, chaque suppression et chaque mise en forme passe
 * par ici ; le texte rendu reste du Markdown bien formé.
 *
 * Fonctions pures : une ligne (ou quelques-unes) entre, une ligne sort.
 */
import { hiddenRanges, isAtom, isStrict, parseInline, type Span, type SpanType } from './inline.ts';
import { isProse, readLine, type Block } from './blocks.ts';
import { questionBreak } from '../../utils/cards.ts';

export interface Edited {
  text: string;
  /** Curseur, ou début et fin de la sélection à reposer. */
  from: number;
  to: number;
  typing: Typing | null;
}

/**
 * Mise en forme en attente pour la prochaine frappe.
 * - `after` : une espace tapée en fin de gras a repoussé les symboles derrière
 *   le curseur ; `length` symboles attendent, `gap` blancs plus tôt.
 * - `next` : « Gras » demandé sans sélection, le prochain texte sera en gras.
 */
export interface Typing {
  after?: { length: number; gap: number };
  next?: SpanType[];
}

const OPEN: Partial<Record<SpanType, string>> = { strong: '**', em: '*', mark: '==', code: '`' };

type Item =
  | { kind: 'text'; text: string }
  | { kind: 'mark'; text: string; id: number; type: SpanType; open: boolean; strict: boolean }
  | { kind: 'caret' };

const isMark = (it: Item | undefined): it is Extract<Item, { kind: 'mark' }> => it?.kind === 'mark';

/** Met les symboles d'aplomb : aucun ne reste seul, vide, ou collé à un blanc. */
function settle(items: Item[]): { items: Item[]; crossed: boolean } {
  let list = items.filter((it) => it.kind !== 'text' || it.text !== '');

  const empty = new Set<number>();
  for (const [i, it] of list.entries()) {
    if (!isMark(it) || !it.open) continue;
    let inside = '';
    for (let j = i + 1; j < list.length; j++) {
      const other = list[j];
      if (isMark(other) && other.id === it.id) break;
      if (other.kind === 'text') inside += other.text;
    }
    if (inside.trim() === '') empty.add(it.id);
  }
  list = list.filter((it) => !isMark(it) || !empty.has(it.id));

  let crossed = false;
  for (let moved = true; moved; ) {
    moved = false;
    for (let i = 0; i < list.length && !moved; i++) {
      const it = list[i];
      if (!isMark(it) || !it.strict) continue;
      const step = it.open ? 1 : -1;
      let j = i + step;
      if (list[j]?.kind === 'caret') j += step;
      const near = list[j];
      if (near?.kind !== 'text') continue;
      const blank = (it.open ? /^\s+/ : /\s+$/).exec(near.text)?.[0];
      if (!blank) continue;
      const rest: Item = { kind: 'text', text: it.open ? near.text.slice(blank.length) : near.text.slice(0, -blank.length) };
      const space: Item = { kind: 'text', text: blank };
      const caret: Item[] = j === i + 2 * step ? [{ kind: 'caret' }] : [];
      if (it.open) {
        // Le curseur sort avec le blanc qui le précède ou le suit.
        const next = list[j + 1]?.kind === 'caret' && rest.text !== '';
        list.splice(i, j - i + 1 + (next ? 1 : 0), ...caret, space, ...(next ? [{ kind: 'caret' } as Item] : []), it, ...(rest.text ? [rest] : []));
      } else {
        list.splice(j, i - j + 1, ...(rest.text ? [rest] : []), it, space, ...caret);
        if (caret.length) crossed = true;
      }
      moved = true;
    }
  }
  return { items: list, crossed };
}

function write(items: Item[], crossed: boolean, typing: Typing | null = null): Edited {
  let text = '';
  const carets: number[] = [];
  let after: Typing['after'];
  for (const [i, it] of items.entries()) {
    if (it.kind !== 'caret') {
      text += it.text;
      continue;
    }
    carets.push(text.length);
    if (!crossed) continue;
    let j = i - 1;
    let gap = 0;
    for (let prev = items[j]; prev?.kind === 'text' && prev.text.trim() === ''; prev = items[--j]) gap += prev.text.length;
    let length = 0;
    for (let prev = items[j]; isMark(prev) && !prev.open && prev.strict; prev = items[--j]) length += prev.text.length;
    if (length) after = { length, gap };
  }
  const from = carets[0] ?? 0;
  return { text, from, to: carets[1] ?? from, typing: after ? { after } : typing };
}

/** Les passages mis en forme d'un texte de plusieurs lignes. */
export function spansOf(text: string, blocks: Block[], math = false): Span[] {
  const out: Span[] = [];
  let at = 0;
  text.split('\n').forEach((line, i) => {
    const b = blocks[i];
    if (isProse(b)) {
      const base = at + b.prefix;
      for (const s of parseInline(line.slice(b.prefix), math)) {
        out.push({ ...s, from: s.from + base, openTo: s.openTo + base, closeFrom: s.closeFrom + base, to: s.to + base });
      }
    }
    at += line.length + 1;
  });
  return out;
}

/** Remplace [from, to) par `insert` dans `text`, dont `spans` donne les mises en forme. */
export function replaceText(text: string, spans: Span[], from: number, to: number, insert: string, typing: Typing | null = null): Edited {
  let f = from;
  let t = to;
  for (const s of spans.filter(isAtom)) {
    if (f < s.to && t > s.from) {
      f = Math.min(f, s.from);
      t = Math.max(t, s.to);
    }
  }

  interface Edge {
    from: number;
    to: number;
    id: number;
    type: SpanType;
    open: boolean;
    strict: boolean;
  }
  let edges: Edge[] = spans
    .flatMap((s, id): Edge[] => {
      if (isAtom(s)) return [];
      const strict = isStrict(s.type);
      return [
        { from: s.from, to: s.openTo, id, type: s.type, open: true, strict },
        { from: s.closeFrom, to: s.to, id, type: s.type, open: false, strict }
      ];
    })
    .sort((a, b) => a.from - b.from);

  if (f === t) {
    const within = edges.find((e) => e.from < f && f < e.to);
    if (within) f = t = within.open ? within.to : within.from;
  } else {
    f = edges.find((e) => e.from < f && f < e.to)?.from ?? f;
    t = edges.find((e) => e.from < t && t < e.to)?.to ?? t;
  }

  // Symboles repoussés par une espace : ils reviennent derrière le curseur.
  const { after, next: armed } = typing ?? {};
  let late: Edge[] = [];
  if (after) {
    const end = t - after.gap;
    const start = end - after.length;
    if (f >= end) {
      late = edges.filter((e) => !e.open && e.from >= start && e.to <= end);
      edges = edges.filter((e) => !late.includes(e));
    }
  }

  const mark = (e: Edge, id = e.id): Item => ({ kind: 'mark', text: text.slice(e.from, e.to), id, type: e.type, open: e.open, strict: e.strict });
  const items: Item[] = [];
  const opened: Edge[] = [];
  const renamed = new Map<number, number>();
  let nextId = spans.length;
  let placed = false;

  const put = (): void => {
    placed = true;
    const breakAt = insert.indexOf('\n');
    const cut = breakAt < 0 ? [] : [...opened];
    if (armed?.length && insert.trim() !== '' && breakAt < 0) {
      const ids = armed.map(() => nextId++);
      const sign = (i: number, open: boolean): Item => ({ kind: 'mark', text: OPEN[armed[i]] ?? '', id: ids[i], type: armed[i], open, strict: isStrict(armed[i]) });
      items.push(...armed.map((_, i) => sign(i, true)), { kind: 'text', text: insert }, { kind: 'caret' });
      items.push(...armed.map((_, i) => sign(armed.length - 1 - i, false)));
    } else if (cut.length) {
      // Une ligne coupée au milieu d'un passage : il se referme, puis reprend.
      const closing = cut
        .map((e) => ({ from: spans[e.id].closeFrom, to: spans[e.id].to, id: e.id, type: e.type, open: false, strict: e.strict }))
        .sort((a, b) => a.from - b.from);
      items.push({ kind: 'text', text: insert.slice(0, breakAt) }, ...closing.map((e) => mark(e)));
      const reopening = cut.map((e): Item => {
        renamed.set(e.id, nextId);
        return mark(e, nextId++);
      });
      items.push({ kind: 'text', text: insert.slice(breakAt) });
      // Entrée : la frappe reprend dans le passage. Collage : après ce qui est collé.
      items.push(...(breakAt === 0 ? [...reopening, { kind: 'caret' } as Item] : [{ kind: 'caret' } as Item, ...reopening]));
    } else {
      items.push({ kind: 'text', text: insert }, { kind: 'caret' });
    }
    items.push(...late.map((e) => mark(e, renamed.get(e.id))));
  };
  const copy = (a: number, b: number): void => {
    if (!placed && f <= b) {
      let head = a;
      for (const e of late) {
        items.push({ kind: 'text', text: text.slice(head, e.from) });
        head = e.to;
      }
      items.push({ kind: 'text', text: text.slice(head, Math.max(head, f)) });
      put();
    }
    const start = placed ? Math.max(a, t) : a;
    if (start < b) items.push({ kind: 'text', text: text.slice(start, b) });
  };

  let at = 0;
  for (const e of edges) {
    copy(at, e.from);
    if (e.open) opened.push(e);
    else opened.splice(opened.findIndex((o) => o.id === e.id), 1);
    items.push(mark(e, renamed.get(e.id)));
    at = e.to;
  }
  copy(at, text.length);

  const { items: settled, crossed } = settle(items);
  const waiting = armed?.length && insert.trim() === '' ? { next: armed } : null;
  const done = write(settled, crossed || (late.length > 0 && insert.trim() === ''), waiting);
  // Des étoiles qui se touchent peuvent se lire autrement que prévu : la ligne
  // est alors réécrite lettre par lettre. Des symboles tapés exprès sont laissés.
  if (/[*=`[\]{}|!$:]/.test(insert) || reads(done.text, settled)) return done;
  // Markdown ne sait pas tout écrire (`****`) : en dernier recours, un italique
  // collé à un autre passage se perd, plutôt que de laisser voir des étoiles.
  for (const lost of [[], ['em'], ['em', 'strong', 'mark']] as SpanType[][]) {
    const again = rebuild(settled, lost);
    if (reads(again.text, settled)) return again;
  }
  return done;
}

const typed = (items: Item[]): string => items.map((it) => (it.kind === 'text' ? it.text : '')).join('');

/** Le texte se lit-il comme prévu, symboles mis à part ? */
function reads(text: string, items: Item[]): boolean {
  const want = typed(items).split('\n');
  return text.split('\n').every((line, i) => {
    const l = { text: line, at: 0, block: readLine(line) };
    return !isProse(l.block) || plain(lettersOf(l, false)) === (want[i] ?? '').slice(l.block.prefix);
  });
}

/** Réécrit des morceaux dont les symboles se confondent. */
function rebuild(items: Item[], lost: SpanType[]): Edited {
  const letters: Letter[] = [];
  const signs = new Map<Span, [string, string]>();
  const boxes = new Map<number, Span>();
  const open: { id: number; type: SpanType }[] = [];
  let caret = 0;
  for (const it of items) {
    if (it.kind === 'caret') caret = letters.length;
    else if (it.kind === 'mark') {
      if (it.open) open.push(it);
      else open.splice(open.findIndex((o) => o.id === it.id), 1);
      if (it.strict) continue;
      const box = boxes.get(it.id) ?? added(it.type);
      boxes.set(it.id, box);
      signs.set(box, it.open ? [it.text, ''] : [signs.get(box)?.[0] ?? '', it.text]);
    } else {
      for (const ch of it.text.split('')) {
        const around = open.map((o) => o.type).filter((type) => !lost.includes(type));
        letters.push({
          ch,
          types: new Set(ch === '\n' ? [] : around.filter(isStrict)),
          within: ch === '\n' ? [] : open.flatMap((o) => boxes.get(o.id) ?? []),
          at: 0,
          gap: false
        });
      }
    }
  }
  const places: number[] = [];
  const text = join(letters, (s) => signs.get(s) ?? ['', ''], places);
  const from = caret === 0 ? 0 : places[caret - 1] + 1;
  return { text, from, to: from, typing: null };
}

// --- mise en forme d'une sélection -----------------------------------------
// La ligne est lue lettre par lettre, chacune avec ses mises en forme, puis
// réécrite : les passages sont alors toujours bien emboîtés.

interface Letter {
  ch: string;
  /** Gras, italique, surligné. */
  types: Set<SpanType>;
  /** Carte, lien, code qui contiennent la lettre, du plus large au plus étroit. */
  within: Span[];
  at: number;
  /** Le « :: » entre une question et sa réponse : aucune mise en forme ne le franchit. */
  gap: boolean;
}

interface Line {
  text: string;
  at: number;
  block: Block;
}

function linesOf(text: string, blocks: Block[]): Line[] {
  let at = 0;
  return text.split('\n').map((line, i) => {
    const l = { text: line, at, block: blocks[i] };
    at += line.length + 1;
    return l;
  });
}

const isBlank = (l: Letter): boolean => l.gap || l.ch.trim() === '';

function lettersOf(l: Line, math: boolean): Letter[] {
  const text = l.text.slice(l.block.prefix);
  const spans = parseInline(text, math);
  const hidden = hiddenRanges(spans.filter((s) => !isAtom(s)));
  const atoms = spans.filter(isAtom);
  const gap = questionBreak(text, true);
  const out: Letter[] = [];
  for (let at = 0; at < text.length; ) {
    const skip = hidden.find(([a, b]) => at >= a && at < b);
    if (skip) {
      at = skip[1];
      continue;
    }
    if (gap && at === gap[0]) {
      out.push({ ch: text.slice(...gap), types: new Set(), within: [], at: at + l.block.prefix, gap: true });
      at = gap[1];
      continue;
    }
    const end = atoms.find((a) => a.from === at)?.to ?? at + 1;
    const around = spans.filter((s) => s.openTo <= at && s.closeFrom >= end && !isAtom(s));
    out.push({
      ch: text.slice(at, end),
      types: new Set(around.filter((s) => isStrict(s.type)).map((s) => s.type)),
      within: around.filter((s) => !isStrict(s.type)),
      at: at + l.block.prefix,
      gap: false
    });
    at = end;
  }
  return out;
}

/** Symboles d'une carte, d'un lien ou d'un code, tels qu'écrits dans la note. */
type Signs = (s: Span) => [string, string];

/** Réécrit les lettres ; `places` reçoit la position de chacune. */
function join(letters: Letter[], signs: Signs, places: number[]): string {
  let out = '';
  const run = (from: number, to: number, depth: number, done: Set<SpanType>): void => {
    let i = from;
    while (i < to) {
      // L'unité : une lettre, ou tout ce que contient la carte ou le lien qui commence ici.
      const box = letters[i].within[depth];
      const unit = (k: number): number => {
        const b = letters[k].within[depth];
        let e = k + 1;
        while (b && e < to && letters[e].within[depth] === b) e++;
        return e;
      };
      let best: SpanType | null = null;
      let bestEnd = i;
      for (const type of ['strong', 'mark', 'em'] as const) {
        if (done.has(type)) continue;
        let e = i;
        for (let next; e < to; e = next) {
          next = unit(e);
          if (!letters.slice(e, next).every((l) => l.types.has(type))) break;
        }
        while (e > i && isBlank(letters[e - 1])) e--;
        if (e > bestEnd && !isBlank(letters[i])) [best, bestEnd] = [type, e];
      }
      if (best) {
        const sign = OPEN[best] ?? '';
        out += sign;
        run(i, bestEnd, depth, new Set(done).add(best));
        out += sign;
        i = bestEnd;
      } else if (box) {
        const end = unit(i);
        const [open, close] = signs(box);
        out += open;
        run(i, end, depth + 1, done);
        out += close;
        i = end;
      } else {
        places[i] = out.length;
        out += letters[i].ch;
        i++;
      }
    }
  };
  run(0, letters.length, 0, new Set());
  return out;
}

const plain = (letters: Letter[]): string => letters.map((l) => l.ch).join('');

type Change = (letters: Letter[], from: number, to: number) => void;

/** Applique `change` aux lettres choisies de chaque ligne, et repose la sélection. */
function eachLine(text: string, blocks: Block[], from: number, to: number, math: boolean, change: Change, added?: Signs): Edited {
  let selFrom = -1;
  let selTo = to;
  let at = 0;
  const out = linesOf(text, blocks).map((l) => {
    let result = l.text;
    const letters = isProse(l.block) && l.at + l.text.length >= from && l.at <= to ? lettersOf(l, math) : [];
    let [f, t] = chosen(letters, from - l.at, to - l.at);
    if (f < t) {
      // Une mise en forme ne s'arrête pas au milieu d'un code.
      const code = (k: number): Span | undefined => letters[k]?.within.find((s) => s.type === 'code');
      while (f > 0 && code(f) && code(f - 1) === code(f)) f--;
      while (t < letters.length && code(t) && code(t - 1) === code(t)) t++;
      const body = l.text.slice(l.block.prefix);
      change(letters, f, t);
      const places: number[] = [];
      const signs: Signs = (s) => (body.length >= s.to && s.from >= 0 ? [body.slice(s.from, s.openTo), body.slice(s.closeFrom, s.to)] : added ? added(s) : ['', '']);
      const next = join(letters, signs, places);
      // Garde-fou : si la réécriture se lisait autrement, la ligne ne bouge pas.
      const line = { ...l, text: l.text.slice(0, l.block.prefix) + next };
      if (plain(lettersOf(line, math)) === plain(letters)) {
        result = line.text;
        if (selFrom < 0) selFrom = at + l.block.prefix + places[f];
        selTo = at + l.block.prefix + places[t - 1] + letters[t - 1].ch.length;
      }
    }
    at += result.length + 1;
    return result;
  });
  return { text: out.join('\n'), from: selFrom < 0 ? from : selFrom, to: selFrom < 0 ? to : selTo, typing: null };
}

/** Le curseur après une remise en forme : derrière la même lettre qu'avant. */
function sameSpot(before: string, after: string, blocks: Block[], at: number, math: boolean): number {
  const lines = linesOf(before, blocks);
  const n = lines.findIndex((l) => at <= l.at + l.text.length);
  const seen = lettersOf(lines[n], math).filter((l) => l.at < at - lines[n].at).length;
  const line = linesOf(after, blocks)[n];
  const last = lettersOf(line, math)[seen - 1];
  return line.at + (last ? last.at + last.ch.length : line.block.prefix);
}

/** Lettres comprises entre deux positions, sans les blancs du bord. */
function chosen(letters: Letter[], from: number, to: number): [number, number] {
  let f = letters.findIndex((l) => l.at + l.ch.length > from);
  let t = letters.length;
  while (t > 0 && letters[t - 1].at >= to) t--;
  if (f < 0) return [0, 0];
  while (f < t && isBlank(letters[f])) f++;
  while (f < t && isBlank(letters[t - 1])) t--;
  return [f, Math.max(f, t)];
}

/** Mises en forme communes à toute la sélection (ou autour du curseur). */
export function activeTypes(text: string, blocks: Block[], from: number, to: number, math = false): Set<SpanType> {
  let common: SpanType[] | undefined;
  for (const l of linesOf(text, blocks)) {
    if (!isProse(l.block) || l.at + l.text.length < from || l.at > to) continue;
    if (from === to) {
      const at = from - l.at - l.block.prefix;
      const spans = parseInline(l.text.slice(l.block.prefix), math);
      return new Set(spans.filter((s) => s.openTo <= at && s.closeFrom >= at && !isAtom(s)).map((s) => s.type));
    }
    const letters = lettersOf(l, math);
    const [f, t] = chosen(letters, from - l.at, to - l.at);
    for (const letter of letters.slice(f, t)) {
      if (isBlank(letter)) continue;
      const here = [...letter.types, ...letter.within.map((s) => s.type)];
      common = common ? common.filter((type) => here.includes(type)) : here;
    }
  }
  return new Set(common);
}

/** Le mot sous le curseur : « Gras » sans sélection le vise tout entier. */
function wordAt(text: string, at: number): [number, number] {
  let f = at;
  let t = at;
  while (f > 0 && /[\p{L}\p{N}_’'-]/u.test(text[f - 1])) f--;
  while (t < text.length && /[\p{L}\p{N}_’'-]/u.test(text[t])) t++;
  return f < at && t > at ? [f, t] : [at, at];
}

/** Met en forme la sélection, ou l'enlève si elle l'est déjà partout. */
export function toggleType(text: string, blocks: Block[], from: number, to: number, type: SpanType, math = false): Edited {
  const caret = from === to;
  const active = activeTypes(text, blocks, from, to, math).has(type);
  let f = from;
  let t = to;
  if (caret && active) {
    const spans = spansOf(text, blocks, math);
    const s = spans.find((x) => x.type === type && x.openTo <= from && x.closeFrom >= from);
    if (!s) return { text, from, to, typing: null };
    // Au bord du passage, l'enlever veut dire : la suite sera normale. Les
    // passages plus étroits finissent là aussi, mais eux doivent continuer.
    const inner = spans.filter((x) => x.from >= s.openTo && x.to <= s.closeFrom && !isAtom(x));
    const bare = (a: number, b: number): boolean => hiddenRanges(inner).reduce((at, [x, y]) => (x <= at ? Math.max(at, y) : at), a) >= b;
    const leave = (at: number, side: Span[]): Edited => {
      const next = side.filter((x) => isStrict(x.type)).map((x) => x.type);
      return { text, from: at, to: at, typing: next.length ? { next } : null };
    };
    if (bare(from, s.closeFrom)) return leave(s.to, inner.filter((x) => x.closeFrom >= from));
    if (bare(s.openTo, from)) return leave(s.from, inner.filter((x) => x.openTo <= from));
    [f, t] = [s.openTo, s.closeFrom];
  } else if (caret) {
    [f, t] = wordAt(text, from);
    if (f === t) return { text, from, to, typing: { next: [type] } };
  }
  const box = type === 'code' ? added('code') : null;
  const done = eachLine(
    text,
    blocks,
    f,
    t,
    math,
    (letters, a, b) => {
      for (const l of letters.slice(a, b)) {
        if (!box) {
          if (active) l.types.delete(type);
          else if (!l.gap) l.types.add(type);
        } else if (active) l.within = l.within.filter((s) => s.type !== 'code');
      }
      if (box && !active) enclose(letters, a, b, box);
    },
    () => ['`', '`']
  );
  if (!caret) return done;
  const at = sameSpot(text, done.text, blocks, from, math);
  return { ...done, from: at, to: at };
}

/** Retire toute mise en forme des mots choisis ; les cartes et les liens restent. */
export function clearTypes(text: string, blocks: Block[], from: number, to: number, math = false): Edited {
  return eachLine(text, blocks, from, to, math, (letters, a, b) => {
    for (const l of letters.slice(a, b)) {
      l.types.clear();
      l.within = l.within.filter((s) => s.type !== 'code');
    }
  });
}

/** Un passage qui n'est pas encore dans la note : ses symboles sont fournis à part. */
const added = (type: SpanType): Span => ({ type, from: -1, openTo: -1, closeFrom: -1, to: -1, data: '' });

/** Met les lettres [f, t) dans `box`, élargi pour ne couper ni lien ni carte. */
function enclose(letters: Letter[], f: number, t: number, box: Span): void {
  if (letters.slice(f, t).some((l) => l.gap)) return;
  let from = f;
  let to = t;
  // Rien ne se met dans un code : tout s'y lit tel quel.
  const sealed = (l: Letter): Span[] => l.within.filter((s) => s.type !== 'code');
  const shared = (): number => {
    let depth = 0;
    for (;;) {
      const s = sealed(letters[from])[depth];
      if (!s || !letters.slice(from, to).every((l) => sealed(l)[depth] === s)) return depth;
      depth++;
    }
  };
  for (;;) {
    const depth = shared();
    const first = letters[from].within[depth];
    const last = letters[to - 1].within[depth];
    if (first && letters[from - 1]?.within[depth] === first) from--;
    else if (last && letters[to]?.within[depth] === last) to++;
    else {
      for (const l of letters.slice(from, to)) l.within = [...l.within.slice(0, depth), box, ...l.within.slice(depth)];
      return;
    }
  }
}

/** Cache la sélection dans une carte ; `null` s'il n'y a rien à cacher. */
export function hide(text: string, blocks: Block[], from: number, to: number, n: number, math = false): Edited | null {
  let hidden = false;
  const done = eachLine(
    text,
    blocks,
    from,
    to,
    math,
    (letters, a, b) => {
      const some = letters.slice(a, b);
      // Un mot déjà caché, ou une question : la ligne est déjà une carte.
      if (letters.some((l) => l.gap) || some.some((l) => l.within.some((s) => s.type === 'cloze'))) return;
      hidden = true;
      enclose(letters, a, b, added('cloze'));
    },
    () => [`{{c${n}::`, '}}']
  );
  return hidden && done.text !== text ? done : null;
}

/** Où mène un lien : une adresse, ou le titre d'une autre note. */
export type Target = { url: string } | { note: string };

/** Fait un lien de la sélection ; sans sélection, l'adresse ou le titre sert de texte. */
export function linkTo(text: string, blocks: Block[], from: number, to: number, target: Target, math = false): Edited {
  const signs: [string, string] =
    'url' in target ? ['[', `](${target.url.trim().replaceAll('(', '%28').replaceAll(')', '%29').replaceAll(' ', '%20')})`] : [`[[${target.note}|`, ']]'];
  if (from === to) {
    const link = 'url' in target ? `[${target.url.trim().replace(/[[\]]/g, '')}${signs[1]}` : `[[${target.note}]]`;
    const at = from + link.length;
    return { text: text.slice(0, from) + link + text.slice(from), from: at, to: at, typing: null };
  }
  return eachLine(
    text,
    blocks,
    from,
    to,
    math,
    (letters, a, b) => {
      for (const l of letters.slice(a, b)) l.within = l.within.filter((s) => s.type !== 'link' && s.type !== 'wiki');
      enclose(letters, a, b, added('link'));
    },
    () => signs
  );
}

// --- début de ligne --------------------------------------------------------

export type LineStyle = 'text' | 'h1' | 'h2' | 'h3' | 'bullet' | 'number' | 'task' | 'quote';

export function styleOf(b: Block): LineStyle {
  if (b.kind === 'heading') return b.level === 1 ? 'h1' : b.level === 2 ? 'h2' : 'h3';
  if (b.kind === 'item') return b.done !== null ? 'task' : /^\d/.test(b.marker) ? 'number' : 'bullet';
  return b.quote ? 'quote' : 'text';
}

/** Donne ce style aux lignes, ou le leur retire si toutes l'ont déjà. */
export function setLineStyle(text: string, blocks: Block[], from: number, to: number, style: LineStyle): Edited {
  const lines = linesOf(text, blocks);
  const mine: Line[] = lines.filter((l) => isProse(l.block) && l.at + l.text.length >= from && l.at <= to);
  const several = mine.some((l) => l.text.trim() !== '') && mine.length > 1;
  const touched = several ? mine.filter((l) => l.text.trim() !== '') : mine;
  const wanted = touched.every((l) => styleOf(l.block) === style) ? 'text' : style;
  let number = 0;
  let at = 0;
  const move = (pos: number, l: Line, prefix: string): number => at + prefix.length + Math.max(0, pos - l.at - l.block.prefix);
  let selFrom = from;
  let selTo = to;
  const out = lines.map((l) => {
    let result = l.text;
    if (touched.includes(l)) {
      const list = wanted === 'bullet' || wanted === 'number' || wanted === 'task';
      const indent = list && l.block.kind === 'item' ? (/^\s*/.exec(l.text)?.[0] ?? '') : '';
      const prefix =
        indent + { text: '', h1: '# ', h2: '## ', h3: '### ', bullet: '- ', number: `${++number}. `, task: '- [ ] ', quote: '> ' }[wanted];
      result = prefix + l.text.slice(l.block.prefix);
      if (from >= l.at && from <= l.at + l.text.length) selFrom = move(from, l, prefix);
      if (to >= l.at && to <= l.at + l.text.length) selTo = move(to, l, prefix);
    } else {
      if (from >= l.at && from <= l.at + l.text.length) selFrom = at + from - l.at;
      if (to >= l.at && to <= l.at + l.text.length) selTo = at + to - l.at;
    }
    at += result.length + 1;
    return result;
  });
  return { text: out.join('\n'), from: selFrom, to: selTo, typing: null };
}

/** Ce que la touche Entrée ajoute pour poursuivre une liste ou une citation. */
export function nextPrefix(line: string): string {
  const b = readLine(line);
  const lead = '> '.repeat(b.quote);
  if (b.kind !== 'item') return lead;
  const own = line.slice(0, b.prefix).replace(/^(?:>\s?)*/, '');
  const indent = /^\s*/.exec(own)?.[0] ?? '';
  const marker = b.marker.replace(/\d+/, (n) => String(Number(n) + 1));
  return `${lead}${indent}${marker} ${b.done === null ? '' : '[ ] '}`;
}

/** Remet dans l'ordre les numéros qui suivent la ligne `i`, au même retrait. */
export function renumber(lines: string[], i: number): { line: number; text: string }[] {
  const first = readLine(lines[i]);
  if (!/^\d/.test(first.marker)) return [];
  const out: { line: number; text: string }[] = [];
  let n = parseInt(first.marker, 10);
  for (let j = i + 1; j < lines.length; j++) {
    const b = readLine(lines[j]);
    if (b.kind !== 'item' || b.level < first.level || b.quote !== first.quote) break;
    if (b.level > first.level) continue;
    if (!/^\d/.test(b.marker)) break;
    n++;
    if (parseInt(b.marker, 10) === n) break;
    out.push({ line: j, text: lines[j].replace(/\d+/, String(n)) });
  }
  return out;
}
