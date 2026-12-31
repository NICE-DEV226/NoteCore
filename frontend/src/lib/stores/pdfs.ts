/**
 * Lit en arrière-plan le texte des PDF joints, pour que la recherche les
 * trouve. Un fichier à la fois : on continue d'écrire pendant ce temps.
 */
import { api } from '../api/client';
import { loadPdfjs } from '../utils/pdfjs';
import { pdfPages } from '../utils/pdfText';

/** Un PDF illisible le restera : le relire à chaque démarrage n'y changerait rien. */
const HOPELESS = new Set(['PasswordException', 'InvalidPDFException']);

/** Échec imprévu : pas de nouvel essai avant le prochain démarrage. */
const failed = new Set<string>();
let running = false;

export function readPdfs(): void {
  if (running) return;
  running = true;
  void readAll()
    .catch((err) => console.warn('reading the PDFs failed:', err))
    .finally(() => (running = false));
}

async function readAll(): Promise<void> {
  const next = async (): Promise<string | undefined> => (await api.unreadPdfs()).find((id) => !failed.has(id));
  for (let id = await next(); id; id = await next()) {
    try {
      const pdfjs = await loadPdfjs();
      const { dataBase64 } = await api.readAttachment(id);
      const bytes = Uint8Array.from(atob(dataBase64), (c) => c.charCodeAt(0));
      const pages = await pdfPages(pdfjs, bytes).catch((err: Error) => {
        if (HOPELESS.has(err.name)) return [];
        throw err;
      });
      await api.savePdfText(id, pages);
    } catch (err) {
      failed.add(id);
      console.warn('reading a PDF failed:', err);
    }
  }
}
