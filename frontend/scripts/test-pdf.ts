// Le texte d'un PDF, lu par le vrai pdf.js, page par page.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { joinLines, pdfPages } from '../src/lib/utils/pdfText.ts';

let ok = true;
function check(name: string, pass: boolean, got?: unknown): void {
  console.log(`${pass ? 'PASS' : 'FAIL'} — ${name}${pass ? '' : ` : ${JSON.stringify(got)}`}`);
  if (!pass) ok = false;
}

/** Un PDF minimal : une page par liste de lignes. */
function pdf(pages: string[][]): Uint8Array {
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  ];
  pages.forEach((lines, i) => {
    const text = `BT /F1 12 Tf 14 TL 72 720 Td ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`
    );
  });
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}

const pages = await pdfPages(pdfjs, pdf([['The cell membrane', 'lets glu-', 'cose in.'], [], ['M\xe9iose']]));
check('une entrée par page, même vide', pages.length === 3 && pages[1] === '', pages);
check('lignes réunies, mot coupé recollé', pages[0] === 'The cell membrane lets glucose in.', pages[0]);
check('accents', pages[2] === 'Méiose', pages[2]);

const bad = await pdfPages(pdfjs, new TextEncoder().encode('not a pdf')).then(() => '', (e: Error) => e.name);
check('un fichier qui n’est pas un PDF est reconnu', bad === 'InvalidPDFException', bad);

check('un tiret dans la ligne reste', joinLines('well-known\nfact') === 'well-known fact');
check('un tiret avant une majuscule reste', joinLines('Saint-\nPierre') === 'Saint- Pierre');

if (!ok) process.exit(1);
