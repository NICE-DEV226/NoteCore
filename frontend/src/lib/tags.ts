/**
 * Étiquettes. Les majuscules ne comptent pas : une note importée peut porter
 * « SQL » quand une autre a « sql ».
 */
export interface TagUse {
  tag: string;
  /** Nombre de notes qui la portent. */
  count: number;
}

export const sameTag = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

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
