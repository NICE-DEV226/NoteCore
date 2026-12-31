<script lang="ts">
  /**
   * Visionneuse de pièces jointes : lire sans quitter NoteCore. Images (zoom),
   * PDF (pdf.js, embarqué : aucun module du système requis), Markdown, texte et
   * code, tableaux CSV, contenu d'une archive .zip, audio et vidéo. Pour le
   * reste — ou sur demande — ouverture avec l'application du système.
   *
   * Tout est rendu sans exécuter le contenu : le texte passe par textContent,
   * le Markdown par notre moteur (échappé puis balisé), un PDF par pdf.js dans
   * son worker, une image par <img>.
   */
  import { onMount, tick } from 'svelte';
  import { modal } from '../utils/modal';
  import Icon from './Icon.svelte';
  import { api } from '../api/client';
  import { renderMarkdown } from '../editor/markdown';
  import { loadPdfjs } from '../utils/pdfjs';
  import { closeViewer, formatBytes, kindOf, KIND_LABELS, stepViewer, viewer, type FileKind } from '../stores/files';
  import { selectNote } from '../stores/workspace';
  import type { ArchiveEntry } from '../api/types';
  import { tr, trn } from '../i18n.ts';

  type PdfDoc = { numPages: number; getPage(n: number): Promise<any>; destroy(): Promise<void> };

  const vs = $derived($viewer);
  const file = $derived(vs?.current ?? null);
  const kind = $derived<FileKind>(file ? kindOf(file) : 'other');
  const position = $derived(vs ? vs.siblings.findIndex((a) => a.id === vs.current.id) : -1);
  const total = $derived(vs?.siblings.length ?? 0);

  let loading = $state(false);
  let error = $state('');
  let notice = $state('');
  let blobUrl = $state('');
  let text = $state('');
  let partial = $state(false);
  let rows = $state<string[][]>([]);
  let entries = $state<ArchiveEntry[]>([]);
  let archiveTruncated = $state(false);
  let zoom = $state(1);
  let pdfEl = $state<HTMLDivElement | null>(null);
  let pdfDoc: PdfDoc | null = null;
  let pdfPages = $state(0);

  const MAX_TEXT_CHARS = 1_000_000;
  const MAX_ROWS = 500;
  const MAX_COLS = 60;

  function toBytes(base64: string): Uint8Array<ArrayBuffer> {
    const bin = atob(base64);
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** Découpe un CSV/TSV en respectant les guillemets ; détecte « , », « ; » ou tabulation. */
  function parseTable(src: string): string[][] {
    const firstLine = src.split('\n', 1)[0] ?? '';
    const delim = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
    const out: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < src.length && out.length <= MAX_ROWS; i++) {
      const c = src[i];
      if (quoted) {
        if (c === '"' && src[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === delim) {
        row.push(cell);
        cell = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && src[i + 1] === '\n') i++;
        row.push(cell);
        out.push(row.slice(0, MAX_COLS));
        row = [];
        cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) {
      row.push(cell);
      out.push(row.slice(0, MAX_COLS));
    }
    return out;
  }

  /** pdf.js ne parle qu'anglais, et pour des développeurs. */
  function explain(err: unknown): string {
    if (!(err instanceof Error)) return tr('This file cannot be read.');
    if (err.name === 'PasswordException') return tr('This PDF is protected by a password. “Open” shows it with the application of your system.');
    if (err.name === 'InvalidPDFException') return tr('This file is damaged, or is not a PDF.');
    return err.message;
  }

  async function destroyPdf(): Promise<void> {
    const d = pdfDoc;
    pdfDoc = null;
    pdfPages = 0;
    if (pdfEl) pdfEl.replaceChildren();
    if (d) await d.destroy().catch(() => undefined);
  }

  // Charge le contenu à chaque changement de pièce jointe.
  $effect(() => {
    const current = file;
    const k = kind;
    if (!current) return;
    let cancelled = false;
    let created = '';
    loading = true;
    error = '';
    notice = '';
    blobUrl = '';
    text = '';
    partial = false;
    rows = [];
    entries = [];
    zoom = 1;
    void destroyPdf();

    void (async () => {
      try {
        if (k === 'other') return;
        if (k === 'archive') {
          const listing = await api.listArchive(current.id);
          if (!cancelled) {
            entries = listing.entries;
            archiveTruncated = listing.truncated;
          }
          return;
        }
        const data = await api.readAttachment(current.id);
        if (cancelled) return;
        const bytes = toBytes(data.dataBase64);
        if (k === 'image' || k === 'audio' || k === 'video') {
          created = URL.createObjectURL(new Blob([bytes], { type: data.mime || 'application/octet-stream' }));
          blobUrl = created;
        } else if (k === 'pdf') {
          await renderPdf(bytes, () => cancelled);
        } else {
          let decoded = new TextDecoder('utf-8').decode(bytes);
          if (decoded.length > MAX_TEXT_CHARS) {
            decoded = decoded.slice(0, MAX_TEXT_CHARS);
            partial = true;
          }
          text = decoded;
          if (k === 'table') rows = parseTable(decoded);
        }
      } catch (err) {
        if (!cancelled) error = explain(err);
      } finally {
        if (!cancelled) loading = false;
      }
    })();

    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
      void destroyPdf();
    };
  });

  async function renderPdf(bytes: Uint8Array, isCancelled: () => boolean): Promise<void> {
    const pdfjs = await loadPdfjs();
    const doc = (await pdfjs.getDocument({ data: bytes.slice() }).promise) as unknown as PdfDoc;
    if (isCancelled()) {
      await doc.destroy();
      return;
    }
    pdfDoc = doc;
    pdfPages = doc.numPages;
    loading = false;
    await tick(); // le conteneur est affiché : on peut mesurer sa largeur
    await layoutPdf();
    if (!vs?.find) return;
    const page = await api.pdfPage(vs.current.id, vs.find).catch(() => 0);
    if (pdfDoc === doc) pdfEl?.children[page - 1]?.scrollIntoView();
  }

  let observer: IntersectionObserver | null = null;

  /** Prépare un emplacement par page ; chaque page n'est dessinée que lorsqu'elle approche de l'écran. */
  async function layoutPdf(): Promise<void> {
    const doc = pdfDoc;
    const host = pdfEl;
    if (!doc || !host) return;
    observer?.disconnect();
    host.replaceChildren();

    const first = await doc.getPage(1);
    const base = first.getViewport({ scale: 1 });
    const width = Math.max(240, (host.clientWidth - 48) * zoom);
    const scale = width / base.width;
    const height = base.height * scale;

    observer = new IntersectionObserver(
      (items) => {
        for (const item of items) {
          if (!item.isIntersecting) continue;
          const el = item.target as HTMLDivElement;
          observer?.unobserve(el);
          void drawPage(el, Number(el.dataset.page), width);
        }
      },
      { root: host, rootMargin: '600px 0px' }
    );
    for (let i = 1; i <= doc.numPages; i++) {
      const slot = document.createElement('div');
      slot.className = 'pdf-page';
      slot.dataset.page = String(i);
      slot.style.width = `${width}px`;
      slot.style.height = `${height}px`;
      host.appendChild(slot);
      observer.observe(slot);
    }
  }

  async function drawPage(slot: HTMLDivElement, n: number, width: number): Promise<void> {
    const doc = pdfDoc;
    if (!doc) return;
    try {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const ratio = window.devicePixelRatio || 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      slot.style.height = `${viewport.height}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      await page.render({ canvasContext: ctx, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined }).promise;
      if (pdfDoc === doc) slot.replaceChildren(canvas);
    } catch {
      /* page annulée (fichier changé ou fermé) */
    }
  }

  // Un changement de zoom redessine le PDF.
  let lastZoom = 1;
  $effect(() => {
    const z = zoom;
    if (kind === 'pdf' && pdfDoc && z !== lastZoom) void layoutPdf();
    lastZoom = z;
  });

  function zoomBy(factor: number): void {
    zoom = Math.min(4, Math.max(0.4, +(zoom * factor).toFixed(3)));
  }

  async function openWithSystem(): Promise<void> {
    if (!file) return;
    notice = '';
    try {
      await api.openAttachment(file.id);
    } catch (err) {
      notice = err instanceof Error ? err.message : tr('The file could not be opened.');
    }
  }

  async function saveAs(): Promise<void> {
    if (!file) return;
    notice = '';
    try {
      await api.saveAttachment(file.id);
    } catch (err) {
      notice = err instanceof Error ? err.message : tr('The file could not be saved.');
    }
  }

  function goToNote(): void {
    const id = file?.noteId;
    closeViewer();
    if (id) void selectNote(id);
  }

  onMount(() => () => observer?.disconnect());

  const behave = modal(closeViewer, (e) => {
    const zoomable = kind === 'image' || kind === 'pdf';
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      stepViewer(e.key === 'ArrowRight' ? 1 : -1);
    } else if (zoomable && (e.key === '+' || e.key === '=' || e.key === '-')) {
      e.preventDefault();
      zoomBy(e.key === '-' ? 0.8 : 1.25);
    }
  });
</script>

{#if file}
  <div class="overlay" role="presentation" onmousedown={(e) => e.target === e.currentTarget && closeViewer()}>
    <div class="dialog viewer" {@attach behave} role="dialog" aria-modal="true" aria-label={tr('Reading {name}', { name: file.filename })} tabindex="-1">
      <header>
        <div class="title">
          <div class="names">
            <strong title={file.filename}>{file.filename}</strong>
            <span>{KIND_LABELS[kind]}, {formatBytes(file.size)}{#if pdfPages}{trn(pdfPages, ', {n} page', ', {n} pages')}{/if}{tr(', in “{title}”', { title: file.noteTitle || tr('Untitled') })}</span>
          </div>
        </div>

        <div class="actions">
          {#if total > 1}
            <button class="icon-btn" aria-label={tr('Previous file')} title={tr('Previous (←)')} disabled={position <= 0} onclick={() => stepViewer(-1)}><Icon name="chevron-left" size={16} /></button>
            <span class="count">{position + 1} / {total}</span>
            <button class="icon-btn" aria-label={tr('Next file')} title={tr('Next (→)')} disabled={position >= total - 1} onclick={() => stepViewer(1)}><Icon name="chevron-right" size={16} /></button>
          {/if}
          {#if kind === 'image' || kind === 'pdf'}
            <button class="icon-btn" aria-label={tr('Zoom out')} title={tr('Zoom out (-)')} onclick={() => zoomBy(0.8)}><Icon name="zoom-out" size={16} /></button>
            <button class="btn ghost sm" title={tr('Actual size')} onclick={() => (zoom = 1)}>{tr('{n}%', { n: Math.round(zoom * 100) })}</button>
            <button class="icon-btn" aria-label={tr('Zoom in')} title={tr('Zoom in (+)')} onclick={() => zoomBy(1.25)}><Icon name="zoom-in" size={16} /></button>
          {/if}
          <span class="sep"></span>
          <button class="btn sm" title={tr('Open with the system application')} onclick={() => void openWithSystem()}>{tr('Open')}</button>
          <button class="btn sm" title={tr('Save a copy')} onclick={() => void saveAs()}>{tr('Save')}</button>
          <button class="btn sm" title={tr('Go to the note')} onclick={goToNote}>{tr('View note')}</button>
          <button class="icon-btn" aria-label={tr('Close')} title={tr('Close (Esc)')} onclick={closeViewer}><Icon name="x" size={17} /></button>
        </div>
      </header>

      {#if notice}
        <p class="message error" role="alert">{notice}</p>
      {/if}

      <div class="body" class:centered={kind === 'image' || kind === 'audio' || kind === 'video'}>
        <!-- Le conteneur du PDF doit exister pendant le chargement : pdf.js y dessine. -->
        {#if kind === 'pdf'}
          <div class="pdf" bind:this={pdfEl} hidden={loading || !!error}></div>
        {/if}
        {#if loading}
          <p class="state">{tr('Loading…')}</p>
        {:else if error}
          <p class="state error" role="alert">{error}</p>
        {:else if kind === 'image'}
          <div class="scroll"><img src={blobUrl} alt={file.filename} style:width={zoom === 1 ? undefined : `${zoom * 100}%`} class:fit={zoom === 1} /></div>
        {:else if kind === 'pdf'}
          <!-- affiché ci-dessus -->
        {:else if kind === 'audio'}
          <!-- svelte-ignore a11y_media_has_caption -->
          <audio controls src={blobUrl}></audio>
        {:else if kind === 'video'}
          <!-- svelte-ignore a11y_media_has_caption -->
          <video controls src={blobUrl}></video>
        {:else if kind === 'markdown'}
          <article class="markdown">{@html renderMarkdown(text)}</article>
        {:else if kind === 'table'}
          <div class="scroll">
            <table>
              <tbody>
                {#each rows as row, i (i)}
                  <tr>{#each row as cell, j (j)}{#if i === 0}<th>{cell}</th>{:else}<td>{cell}</td>{/if}{/each}</tr>
                {/each}
              </tbody>
            </table>
            {#if rows.length > MAX_ROWS}<p class="hint">{tr('Preview limited to the first {max} rows.', { max: MAX_ROWS })}</p>{/if}
          </div>
        {:else if kind === 'text'}
          <pre class="text">{text}</pre>
          {#if partial}<p class="hint">{tr('Large file: only the beginning is shown. “Open” reads all of it.')}</p>{/if}
        {:else if kind === 'archive'}
          <ul class="archive">
            {#each entries as e (e.name)}
              <li class:dir={e.isDir}>
                <Icon name={e.isDir ? 'folder' : 'file'} size={14} />
                <span class="n">{e.name}</span>
                {#if !e.isDir}<span class="s">{formatBytes(e.size)}</span>{/if}
              </li>
            {/each}
          </ul>
          {#if archiveTruncated}<p class="hint">{tr('List limited to the first entries.')}</p>{/if}
          <p class="hint">{tr('The content is not extracted: “Save” copies the archive, then open it with your archive manager.')}</p>
        {:else}
          <div class="state">
            <Icon name="file" size={34} />
            <p>{tr('NoteCore cannot display this type of file.')}</p>
            <p class="hint">{tr('Open it with your system’s application, or save a copy.')}</p>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .viewer {
    --dialog-w: 70rem;
    height: min(52rem, calc(100vh - 3rem));
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.7rem 0.8rem 0.7rem 1.2rem;
    border-bottom: 1px solid var(--border);
  }
  .title {
    min-width: 0;
  }
  .names {
    display: grid;
    min-width: 0;
  }
  .names strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
    font-size: 0.92rem;
  }
  .names span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-faint);
    font-size: 0.74rem;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
  }
  .count {
    color: var(--text-faint);
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }
  .sep {
    width: 1px;
    height: 18px;
    margin: 0 0.3rem;
    background: var(--border);
  }
  .message {
    border-radius: 0;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    background: var(--panel);
  }
  .body.centered {
    display: grid;
    place-items: center;
  }
  .scroll {
    min-height: 100%;
    overflow: auto;
    padding: 1rem;
    display: grid;
    justify-items: center;
    align-content: start;
  }
  .scroll img {
    max-width: none;
    height: auto;
    border-radius: var(--radius-sm);
    background: var(--code-bg);
  }
  .scroll img.fit {
    max-width: 100%;
    max-height: calc(52rem - 6rem);
    object-fit: contain;
  }
  .pdf[hidden] {
    display: none;
  }
  .pdf {
    height: 100%;
    overflow: auto;
    padding: 1rem;
    display: grid;
    justify-items: center;
    align-content: start;
    gap: 0.8rem;
  }
  .pdf :global(.pdf-page) {
    background: white;
    box-shadow: var(--shadow-md);
    border-radius: 2px;
    overflow: hidden;
  }
  audio {
    width: min(32rem, 90%);
  }
  video {
    max-width: 100%;
    max-height: 100%;
  }
  .state {
    display: grid;
    justify-items: center;
    gap: 0.5rem;
    padding: 3rem 1rem;
    color: var(--text-soft);
    text-align: center;
  }
  .state.error {
    color: var(--danger);
  }
  .state p {
    margin: 0;
  }
  .hint {
    margin: 0.8rem 1.2rem;
    color: var(--text-faint);
    font-size: 0.8rem;
  }
  .text {
    margin: 0;
    padding: 1.1rem 1.4rem;
    font-family: var(--font-mono);
    font-size: 0.84rem;
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text);
    tab-size: 2;
  }
  .markdown {
    max-width: 48rem;
    margin: 0 auto;
    padding: 1.5rem 1.8rem;
    font-family: var(--editor-font);
    line-height: 1.7;
  }
  .markdown :global(pre) {
    padding: 0.8em 1em;
    overflow-x: auto;
    border-radius: var(--radius);
    background: var(--code-bg);
    font-family: var(--font-mono);
    font-size: 0.85em;
  }
  .markdown :global(img) {
    max-width: 100%;
  }
  table {
    border-collapse: collapse;
    font-size: 0.84rem;
  }
  th,
  td {
    max-width: 22rem;
    padding: 0.35rem 0.7rem;
    border: 1px solid var(--border);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--code-bg);
    font-weight: 650;
  }
  .archive {
    margin: 0;
    padding: 0.6rem 0.8rem;
    list-style: none;
    font-size: 0.86rem;
  }
  .archive li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.25rem 0.4rem;
    border-radius: var(--radius-sm);
  }
  .archive li:hover {
    background: var(--hover);
  }
  .archive .n {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-size: 0.8rem;
  }
  .archive .s {
    color: var(--text-faint);
    font-size: 0.76rem;
  }
  .archive li.dir {
    color: var(--text-soft);
  }
</style>
