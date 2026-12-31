/**
 * Rendu Markdown minimal et sûr pour l'aperçu de la V1 (cahier des charges §3.4).
 *
 * Règle de sécurité (cahier des charges §6.4, ARCHITECTURE.md §7) : tout le texte
 * d'entrée est d'abord échappé, puis balisé par ce module uniquement.
 * Aucun HTML inline n'est interprété et seuls les liens http(s)/mailto/
 * internes reçoivent un href. Les images distantes sont limitées à
 * http(s) — jamais `data:`, `file:` ou `javascript:`. Conséquence :
 * aucun contenu actif ne peut atteindre l'aperçu.
 */

import { questionBreak } from '../utils/cards.ts';
import { tr } from '../i18n.ts';

const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function safeHref(url: string): string | null {
  const trimmed = url.trim();
  try {
    if (trimmed.startsWith('#')) return trimmed;
    const u = new URL(trimmed);
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') {
      return trimmed;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Images distantes que l'utilisateur a demandé à voir, pour cette session.
 * Les autres restent un bouton : les charger dès l'ouverture d'une note reçue
 * préviendrait son auteur, et lui donnerait l'adresse IP du lecteur.
 */
const shownImages = new Set<string>();

export function remoteImage(src: string, alt: string): string {
  // Pas de referrer (confidentialité) et chargement différé.
  return `<img class="md-image" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" referrerpolicy="no-referrer">`;
}

export function showRemoteImage(src: string): void {
  shownImages.add(src);
}

/**
 * Une image n'est chargée que depuis http(s). On refuse `javascript:`,
 * `data:` (vecteur de SVG actif) et `file:` : l'aperçu ne doit jamais
 * exécuter ni lire autre chose que le réseau demandé explicitement
 * (cahier des charges §6.4).
 */
function safeImageSrc(url: string): string | null {
  const trimmed = url.trim();
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'http:' || u.protocol === 'https:') return trimmed;
  } catch {
    return null;
  }
  return null;
}

/**
 * Une pièce jointe locale est référencée `attachment:<id>` (ADR-006).
 * L'identifiant est strictement borné : il vient de NoteCore, jamais
 * d'un chemin arbitraire. Les octets sont résolus par l'aperçu, pas ici.
 */
const ATTACHMENT_RE = /^attachment:([A-Za-z0-9-]{1,64})$/;

export function attachmentId(url: string): string | null {
  const m = ATTACHMENT_RE.exec(url.trim());
  return m ? m[1] : null;
}

// --- rendu en ligne (reçoit du texte déjà échappé) ------------------------

/** Décode les entités produites par escapeHtml, pour valider une URL. */
const unescapeHtml = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

// Parenthèses : un niveau d'imbrication toléré dans l'URL (`a_(b)`).
const URL_PART = '((?:[^()]|\\([^()]*\\))+)';
export const IMAGE_RE = new RegExp(`!\\[([^\\]]*)\\]\\(${URL_PART}\\)`, 'g');
export const LINK_RE = new RegExp(`\\[([^\\]]+)\\]\\(${URL_PART}\\)`, 'g');
// Partagées avec l'éditeur (live/inline.ts) : ce qu'il masque est ainsi
// exactement ce que l'aperçu met en forme.
export const CODE_RE = /`([^`\n]+)`/g;
export const CLOZE_RE = /\{\{c(\d{1,2})::(.+?)(?:::(.+?))?\}\}/g;
export const WIKI_RE = /\[\[([^\][|\n]+?)(?:\|([^\][\n]*?))?\]\]/g;
export const STRONG_RE = /\*\*(?=\S)(.+?)(?<=\S)\*\*/g;
export const MARK_RE = /==(?=\S)(.+?)(?<=\S)==/g;
export const EM_RE = /(^|[^*])\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?!\*)/g;

/**
 * Le balisage produit (code, liens, images) est mis de côté sous forme de
 * marqueurs avant le traitement du gras et de l'italique : le contenu d'un
 * code ou d'une URL n'est ainsi jamais retraité. Le caractère NUL est retiré
 * de l'entrée en amont, aucun marqueur ne peut donc être forgé.
 */
function renderInline(text: string): string {
  const stash: string[] = [];
  const keep = (html: string): string => `\u0000${stash.push(html) - 1}\u0000`;

  // code inline d'abord ; un backtick isolé reste un simple caractère
  let out = text.replace(CODE_RE, (_m, code: string) =>
    keep(`<code class="md-inline">${code}</code>`)
  );

  // trous de révision {{c1::réponse}} / {{c1::réponse::indice}} (ADR-007) :
  // dans une note, la réponse reste lisible, mise en évidence. Seules les
  // balises sont isolées : la réponse garde son gras, son lien, etc.
  out = out.replace(CLOZE_RE, (_m, n: string, answer: string, hint?: string) => {
    const title = hint ? tr('Card c{n} — hint: {hint}', { n, hint }) : tr('Card c{n}', { n });
    return `${keep(`<span class="md-cloze" title="${title}">`)}${answer}${keep('</span>')}`;
  });

  // images ![légende](url) — AVANT les liens, sinon le « ! » resterait seul
  out = out.replace(IMAGE_RE, (_m, alt: string, url: string) => {
    const raw = unescapeHtml(url.trim());
    const att = attachmentId(raw);
    if (att) {
      // Résolue de façon asynchrone par l'aperçu (ADR-006).
      return keep(`<img class="md-image md-attachment" data-attachment="${att}" src="" alt="${alt}">`);
    }
    const src = safeImageSrc(raw);
    if (!src) return alt;
    const caption = unescapeHtml(alt);
    if (shownImages.has(src)) return keep(remoteImage(src, caption));
    const host = escapeHtml(new URL(src).host);
    return keep(
      `<button type="button" class="md-remote-image" data-src="${escapeHtml(src)}" data-alt="${alt}" ` +
        `title="${tr('Load the image from {host}', { host })}">${tr('Image on the Internet ({host}): show', { host })}</button>`
    );
  });

  // liens [texte](url) : seules les balises sont isolées, le texte garde
  // son gras / italique
  out = out.replace(LINK_RE, (_m, label: string, url: string) => {
    const raw = unescapeHtml(url.trim());
    const att = attachmentId(raw);
    if (att) {
      return `${keep(`<a class="md-attachment-link" data-attachment="${att}" href="#" title="${tr('Save the attachment')}">`)}${label}${keep('</a>')}`;
    }
    const href = safeHref(raw);
    if (!href) return label;
    return `${keep(`<a href="${escapeHtml(href)}" rel="noreferrer">`)}${label}${keep('</a>')}`;
  });

  // liens « wiki » [[cible]] / [[cible|alias]] : la cible reste brute dans
  // data-wikilink (l'aperçu la résout vers une note), le libellé garde le
  // gras / italique du flux. Placé après les liens […](url) : une syntaxe
  // de lien markdown prime.
  out = out.replace(WIKI_RE, (_m, target: string, alias?: string) => {
    const label = (alias ?? target).trim() || target.trim();
    return `${keep(`<a class="md-wikilink" data-wikilink="${target.trim()}" href="#">`)}${label}${keep('</a>')}`;
  });

  // gras, mise en évidence, italique (imbrication permise)
  out = out.replace(STRONG_RE, '<strong>$1</strong>');
  out = out.replace(MARK_RE, '<mark>$1</mark>');
  out = out.replace(EM_RE, '$1<em>$2</em>');

  return out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => stash[Number(i)] ?? '');
}

/** Une seule ligne de texte mise en forme : une cellule de tableau, une image. */
export const renderText = (raw: string): string => renderInline(escapeHtml(raw.replace(/\u0000/g, '')));

/** Une ligne « Question :: Réponse » s'affiche comme la carte qu'elle est. */
function renderCard(raw: string): string | null {
  const gap = questionBreak(raw);
  if (!gap) return null;
  const part = (name: string, text: string): string => `<span class="md-${name}">${renderText(text)}</span>`;
  return `<span class="md-card">${part('question', raw.slice(0, gap[0]))}${part('answer', raw.slice(gap[1]))}</span>`;
}

/** Les lignes d'un paragraphe : le texte suivi, et les cartes à part. */
function renderLines(lines: string[]): string {
  const out: string[] = [];
  let run: string[] = [];
  const flush = (): void => {
    if (run.length) out.push(renderInline(run.map(escapeHtml).join('<br>')));
    run = [];
  };
  for (const line of lines) {
    const card = renderCard(line);
    if (card) {
      flush();
      out.push(card);
    } else run.push(line);
  }
  flush();
  return out.join('');
}

// --- mise en bloc ----------------------------------------------------------

export const FENCE_RE = /^\s{0,3}```(\S*)\s*$/;
export const HEADING_RE = /^(#{1,6})\s+(.*)$/;
export const HR_RE = /^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/;
export const ITEM_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Découpe une ligne de tableau en cellules (`\|` reste un caractère). */
export function splitCells(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  return body.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

export const isTableStart = (line: string, next: string | undefined): boolean =>
  next !== undefined &&
  line.includes('|') &&
  next.includes('-') &&
  TABLE_SEP_RE.test(next) &&
  splitCells(line).length === splitCells(next).length;

function renderTable(header: string, sep: string, rows: string[]): string {
  const align = splitCells(sep).map((c) =>
    c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : ''
  );
  const cell = (tag: 'th' | 'td', text: string, i: number): string => {
    const style = align[i] ? ` style="text-align:${align[i]}"` : '';
    return `<${tag}${style}>${renderInline(escapeHtml(text))}</${tag}>`;
  };
  const head = splitCells(header).map((c, i) => cell('th', c, i)).join('');
  const body = rows
    .map((r) => {
      const cells = splitCells(r);
      const padded = align.map((_a, i) => cells[i] ?? '');
      return `<tr>${padded.map((c, i) => cell('td', c, i)).join('')}</tr>`;
    })
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function renderItemText(raw: string): string {
  const box = raw.match(/^\[([ xX])\]\s+(.*)$/);
  if (box) {
    const checked = box[1].toLowerCase() === 'x';
    return `<label class="md-task"><input type="checkbox" disabled${checked ? ' checked' : ''}> ${renderCard(box[2]) ?? renderInline(escapeHtml(box[2]))}</label>`;
  }
  return renderCard(raw) ?? renderInline(escapeHtml(raw));
}

/** Rend un bloc de lignes de liste (items et continuations), imbrication comprise. */
function renderList(lines: string[]): string {
  const out: string[] = [];
  const stack: { tag: 'ul' | 'ol'; indent: number }[] = [];

  for (const line of lines) {
    const m = line.match(ITEM_RE);
    if (!m) {
      // continuation indentée : même item, nouvelle ligne
      out.push(`<br>${renderInline(escapeHtml(line.trim()))}`);
      continue;
    }
    const indent = m[1].replace(/\t/g, '    ').length;
    const tag: 'ul' | 'ol' = /^\d/.test(m[2]) ? 'ol' : 'ul';

    if (stack.length === 0) {
      out.push(openList(tag, m[2]));
      stack.push({ tag, indent });
    } else if (indent > stack[stack.length - 1].indent) {
      out.push(openList(tag, m[2])); // sous-liste, dans l'item courant
      stack.push({ tag, indent });
    } else {
      while (stack.length > 1 && indent < stack[stack.length - 1].indent) {
        out.push(`</li></${stack.pop()!.tag}>`);
      }
      const top = stack[stack.length - 1];
      if (top.tag !== tag) {
        out.push(`</li></${top.tag}>`);
        out.push(openList(tag, m[2]));
        stack[stack.length - 1] = { tag, indent: top.indent };
      } else {
        out.push('</li>');
      }
    }
    out.push(`<li>${renderItemText(m[3])}`);
  }
  while (stack.length) out.push(`</li></${stack.pop()!.tag}>`);
  return out.join('');
}

function openList(tag: 'ul' | 'ol', marker: string): string {
  if (tag === 'ol') {
    const start = parseInt(marker, 10);
    if (start > 1) return `<ol start="${start}">`;
  }
  return `<${tag}>`;
}

export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').split('\n');
  const out: string[] = [];
  let para: string[] = [];

  const flushParagraph = () => {
    if (para.length) {
      out.push(`<p>${renderLines(para)}</p>`);
      para = [];
    }
  };
  const startsBlock = (line: string, next: string | undefined): boolean =>
    FENCE_RE.test(line) ||
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    ITEM_RE.test(line) ||
    line.startsWith('>') ||
    isTableStart(line, next);

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // bloc de code : tout est littéral jusqu'à la clôture (ou la fin)
    const fence = line.match(FENCE_RE);
    if (fence) {
      flushParagraph();
      const lang = fence[1] ?? '';
      const buf: string[] = [];
      i++;
      while (i < lines.length && !FENCE_RE.test(lines[i])) buf.push(escapeHtml(lines[i++]));
      i++; // clôture
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
      out.push(`<pre><code${cls}>${buf.join('\n')}</code></pre>`);
      continue;
    }

    if (line.trim() === '') {
      flushParagraph();
      i++;
      continue;
    }

    const heading = line.match(HEADING_RE);
    if (heading) {
      flushParagraph();
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(escapeHtml(heading[2]))}</h${level}>`);
      i++;
      continue;
    }

    if (HR_RE.test(line)) {
      flushParagraph();
      out.push('<hr>');
      i++;
      continue;
    }

    if (line.startsWith('>')) {
      flushParagraph();
      const inner: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) inner.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${renderMarkdown(inner.join('\n'))}</blockquote>`);
      continue;
    }

    if (isTableStart(line, lines[i + 1])) {
      flushParagraph();
      const header = line;
      const sep = lines[i + 1];
      i += 2;
      const rows: string[] = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) rows.push(lines[i++]);
      out.push(renderTable(header, sep, rows));
      continue;
    }

    if (ITEM_RE.test(line)) {
      flushParagraph();
      const block: string[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        if (ITEM_RE.test(cur) && !HR_RE.test(cur)) {
          block.push(cur);
        } else if (cur.trim() === '') {
          // une ligne vide ne ferme pas la liste si un autre item suit
          let j = i;
          while (j < lines.length && lines[j].trim() === '') j++;
          if (j < lines.length && ITEM_RE.test(lines[j]) && !HR_RE.test(lines[j])) {
            i = j;
            continue;
          }
          break;
        } else if (/^\s{2,}\S|^\t/.test(cur) && !startsBlock(cur, undefined)) {
          block.push(cur);
        } else {
          break;
        }
        i++;
      }
      out.push(renderList(block));
      continue;
    }

    // paragraphe : se prolonge jusqu'à une ligne vide ou un autre bloc
    para.push(line);
    i++;
    while (i < lines.length && lines[i].trim() !== '' && !startsBlock(lines[i], lines[i + 1])) {
      para.push(lines[i++]);
    }
    flushParagraph();
  }

  flushParagraph();
  return out.join('\n');
}

/** Ce dont le rendu des formules a besoin ; KaTeX n'est chargé qu'à la demande. */
export interface FormulaEngine {
  renderToString(tex: string, opts?: Record<string, unknown>): string;
}

// Le code d'abord : un « $ » y est un caractère comme un autre.
const FORMULA_RE = /(^ {0,3}```\S*[ \t]*\n[\s\S]*?(?:^ {0,3}```\S*[ \t]*$|(?![\s\S]))|`[^`\n]+`)|\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/gm;

/**
 * Rendu avec formules `$…$` (dans la phrase) et `$$…$$` (centrées). Chacune
 * laisse un marqueur le temps du rendu habituel : la phrase, la liste ou le
 * tableau qui la contient reste ainsi d'un seul tenant. Le HTML de KaTeX est
 * produit localement ; une formule invalide y est signalée en rouge.
 */
export function renderMarkdownMath(source: string, katex: FormulaEngine): string {
  const formulas: { html: string; text: string }[] = [];
  const text = source.replace(/\r\n?/g, '\n').replace(/[\uE000\uE001]/g, '');
  const marked = text.replace(FORMULA_RE, (all: string, code: string | undefined, block: string | undefined, inline: string | undefined, at: number) => {
    if (code !== undefined) return all;
    const displayMode = block !== undefined;
    const html = katex.renderToString((block ?? inline ?? '').trim(), { throwOnError: false, displayMode });
    const mark = `\uE000${formulas.push({ html, text: escapeHtml(all) }) - 1}\uE001`;
    const alone = displayMode && (at === 0 || text[at - 1] === '\n') && /^[ \t]*(\n|$)/.test(text.slice(at + all.length));
    return alone ? `\n\n${mark}\n\n` : mark;
  });
  // Dans une balise (adresse d'un lien, titre de note), la formule redevient du texte.
  return renderMarkdown(marked).replace(/<[^>]*>|\uE000(\d+)\uE001/g, (all: string, n: string | undefined) =>
    n === undefined ? all.replace(/\uE000(\d+)\uE001/g, (_m, i: string) => formulas[+i].text) : formulas[+n].html
  );
}
