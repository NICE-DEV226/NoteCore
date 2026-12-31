/**
 * Étiquettes : les compter, les proposer pendant la frappe. Les majuscules ne
 * comptent pas : une note importée peut porter « SQL » quand une autre a « sql ».
 */
export interface TagUse {
  tag: string;
  /** Nombre de notes qui la portent. */
  count: number;
}

export interface TagOffer extends TagUse {
  /** Le nom tapé, qu'aucune note ne porte encore. */
  fresh: boolean;
}

export const sameTag = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** « #Cell  Biology » → « cell biology ». */
export const cleanTag = (raw: string): string => raw.replace(/^[\s#]+/, '').replace(/\s+/g, ' ').trim().toLowerCase();

export function countTags(notes: { tags?: string[] }[]): TagUse[] {
  const uses = new Map<string, TagUse>();
  for (const n of notes) {
    for (const tag of n.tags ?? []) {
      const use = uses.get(tag.toLowerCase());
      if (use) use.count++;
      else uses.set(tag.toLowerCase(), { tag, count: 1 });
    }
  }
  return [...uses.values()];
}

const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Ce que la liste propose pour `query`, sans égard aux accents : les étiquettes
 * qui commencent ainsi, puis celles dont un mot commence ainsi, puis les autres ;
 * à égalité, la plus utilisée. Le nom tapé vient à la fin s'il est nouveau.
 * `at` : la ligne que `Entrée` choisit. Une étiquette qui contient seulement le
 * texte tapé ne passe pas devant la création.
 */
export function offerTags(all: TagUse[], query: string, has: string[], max = 6): { offers: TagOffer[]; at: number } {
  const typed = cleanTag(query);
  const wanted = plain(typed);
  const rank = (tag: string): number => (tag.startsWith(wanted) ? 0 : tag.includes(` ${wanted}`) ? 1 : 2);
  const found = all
    .map((use) => ({ ...use, fresh: false, name: plain(use.tag) }))
    .filter(({ tag, name }) => name.includes(wanted) && !has.some((t) => sameTag(t, tag)))
    .sort((a, b) => Number(sameTag(b.tag, typed)) - Number(sameTag(a.tag, typed)) || rank(a.name) - rank(b.name) || b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, max);
  const offers: TagOffer[] = found.map(({ tag, count, fresh }) => ({ tag, count, fresh }));
  if (!typed) return { offers, at: -1 };
  if (![...all.map((u) => u.tag), ...has].some((t) => sameTag(t, typed))) offers.push({ tag: typed, count: 0, fresh: true });
  return { offers, at: found.length && rank(found[0].name) === 0 ? 0 : offers.length - 1 };
}
