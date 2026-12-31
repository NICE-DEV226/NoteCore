/**
 * Texte d'un PDF, page par page, pour la recherche. pdf.js est reçu en
 * argument : les tests l'appellent sans navigateur.
 */
type Pdfjs = Pick<typeof import('pdfjs-dist'), 'getDocument'>;

/** Au-delà, la suite n'est pas lue : quelques milliers de pages y tiennent. */
const MAX_CHARS = 4_000_000;

/** Un mot coupé en fin de ligne est recollé : « photo-⏎synthèse » se cherche entier. */
export const joinLines = (text: string): string => text.replace(/(\p{L})[-\u00ad]\n(?=\p{Ll})/gu, '$1').replace(/\s+/g, ' ').trim();

export async function pdfPages(pdfjs: Pdfjs, data: Uint8Array): Promise<string[]> {
  const task = pdfjs.getDocument({ data });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1, chars = 0; n <= doc.numPages && chars < MAX_CHARS; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      pages.push(joinLines(items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('')));
      chars += pages[n - 1].length;
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
