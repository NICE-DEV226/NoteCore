/**
 * Helpers purs de l'éditeur : pièces jointes. Aucun état Svelte ici — tout est testable.
 */
/** Borne miroir du backend : refuser tôt évite un aller-retour inutile. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** Extensions d'image reconnues localement : certaines WebView
 *  laissent `File.type` vide. Le backend affine ensuite le type. */
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|avif|svgz?|ico|tiff?)$/i;

export function looksLikeImage(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXT.test(file.name);
}

/** Légende sûre pour un lien/une image Markdown. */
export function altText(name: string): string {
  return name.replace(/[[\]\n\r]/g, ' ').trim() || 'pièce jointe';
}

/** Lit un fichier en base64 (sans le préfixe data:). */
export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : '');
    };
    reader.onerror = () => reject(reader.error ?? new Error('lecture impossible'));
    reader.readAsDataURL(file);
  });
}

/** Retire du texte les références Markdown à une pièce jointe : une
 *  référence orpheline afficherait une image cassée dans l'aperçu. */
export function stripAttachmentRefs(content: string, attachmentId: string): string {
  const id = attachmentId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reference = new RegExp(`!?\\[[^\\]]*\\]\\(attachment:${id}\\)`, 'g');
  return content.replace(reference, '').replace(/[ \t]+\n/g, '\n');
}

/** Libellé court d'une pièce jointe : taille lisible, nom complet en info. */
export function attachmentSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mio`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} Kio`;
  return `${bytes} o`;
}
