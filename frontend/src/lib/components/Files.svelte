<script lang="ts">
  /**
   * Vue « Fichiers » : toutes les pièces jointes de toutes les notes, à parcourir
   * sans ouvrir chaque note. Filtre par type et par nom, vignettes des images,
   * lecture dans la visionneuse, retour à la note d'origine.
   */
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { api } from '../api/client';
  import {
    attachmentIndex,
    attachmentIndexError,
    formatBytes,
    KIND_LABELS,
    kindOf,
    openAttachmentViewer,
    refreshAttachmentIndex,
    type FileKind
  } from '../stores/files';
  import EmptyState from './EmptyState.svelte';
  import { covers, folders, selectNote } from '../stores/workspace';
  import { formatRelative } from '../utils/format';
  import type { AttachmentRef } from '../api/types';
  import { tr, trn } from '../i18n.ts';

  let query = $state('');
  let kindFilter = $state<FileKind | 'all'>('all');
  let loaded = $state(false);
  let thumbs = $state<Record<string, string>>({});

  onMount(() => {
    void refreshAttachmentIndex().finally(() => (loaded = true));
    return () => {
      for (const url of Object.values(thumbs)) URL.revokeObjectURL(url);
    };
  });

  const items = $derived(
    $attachmentIndex.map((a) => ({ ...a, kind: kindOf(a) }))
  );

  /** Types réellement présents, avec leur nombre, pour ne proposer que des filtres utiles. */
  const kinds = $derived.by(() => {
    const counts = new Map<FileKind, number>();
    for (const i of items) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  });

  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (i) =>
        (kindFilter === 'all' || i.kind === kindFilter) &&
        (!q || i.filename.toLowerCase().includes(q) || i.noteTitle.toLowerCase().includes(q))
    );
  });

  const totalSize = $derived(items.reduce((sum, i) => sum + i.size, 0));
  const folderName = (id?: string | null): string => $folders.find((f) => f.id === id)?.name ?? '';

  const ICONS: Record<FileKind, string> = {
    image: 'image', pdf: 'file-text', markdown: 'file-text', text: 'file-text', table: 'file-text',
    archive: 'file-archive', audio: 'music', video: 'film', other: 'file'
  };

  // Vignettes : chargées quand la carte approche de l'écran, pas toutes d'un coup.
  function thumbnail(node: HTMLElement, att: AttachmentRef) {
    if (kindOf(att) !== 'image' || att.size > 4 * 1024 * 1024) return {};
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      void api.readAttachment(att.id).then((d) => {
        if (!d.mime.startsWith('image/')) return;
        const bin = atob(d.dataBase64);
        const bytes = new Uint8Array(new ArrayBuffer(bin.length));
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        thumbs[att.id] = URL.createObjectURL(new Blob([bytes], { type: d.mime }));
      }).catch(() => undefined);
    }, { rootMargin: '200px' });
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }
</script>

<div class="files">
  <div class="inner">
    <header>
      <div>
        <h1>{tr('Attachments')}</h1>
        <p class="sub">
          {trn(items.length, '{n} file, {size}, stored with your notes.', '{n} files, {size}, stored with your notes.', { size: formatBytes(totalSize) })}
        </p>
      </div>

    </header>

    {#if items.length > 0}
      <div class="tools">
        <input class="input" type="search" bind:value={query} placeholder={tr('Filter by file or note name')} aria-label={tr('Filter files')} />
        <div class="segmented" role="group" aria-label={tr('File type')}>
          <button class:active={kindFilter === 'all'} aria-pressed={kindFilter === 'all'} onclick={() => (kindFilter = 'all')}>{tr('All types')}</button>
          {#each kinds as [k, n] (k)}
            <button class:active={kindFilter === k} aria-pressed={kindFilter === k} onclick={() => (kindFilter = k)}>{KIND_LABELS[k]} {n}</button>
          {/each}
        </div>
      </div>
    {/if}

    {#if $attachmentIndexError}
      <p class="message error" role="alert">{$attachmentIndexError}</p>
    {:else if !loaded}
      <p class="empty">{tr('Loading…')}</p>
    {:else if items.length === 0}
      <EmptyState icon="paperclip" title={tr('No attachments')} message={tr('In a note, the Insert menu adds an image or a file. It will appear here, readable without leaving NoteCore.')} />
    {:else if shown.length === 0}
      <p class="empty">{tr('No file matches this filter.')}</p>
    {:else}
      <ul class="grid">
        {#each shown as f (f.id)}
          <li>
            <button class="card" onclick={() => void openAttachmentViewer(f.id, shown)} title={tr('Read {name}', { name: f.filename })}>
              <span class="thumb" use:thumbnail={f}>
                {#if thumbs[f.id]}
                  <img src={thumbs[f.id]} alt="" />
                {:else}
                  <Icon name={ICONS[f.kind]} size={30} stroke={1.5} />
                  <span class="ext">{f.filename.includes('.') ? f.filename.split('.').pop()?.slice(0, 5) : ''}</span>
                {/if}
              </span>
              <span class="name" title={f.filename}>{f.filename}</span>
              <span class="meta">{KIND_LABELS[f.kind]}, {formatBytes(f.size)}</span>
            </button>
            <button class="note" onclick={() => void selectNote(f.noteId)} title={tr('Go to the note, file added {when}', { when: formatRelative(f.createdAt) })}>
              <i class="square" data-cover={f.folderId ? $covers.get(f.folderId) : undefined}></i>
              <span>{f.noteTitle || tr('Untitled')}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

<style>
  .files {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    background: var(--app-bg);
  }
  .inner {
    max-width: 64rem;
    margin: 0 auto;
    padding: 2.4rem 2.5rem 3rem;
  }
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.5rem;
  }
  h1 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 2rem;
    font-weight: 700;
    letter-spacing: -0.03em;
    line-height: 1.2;
  }
  .sub {
    margin: 0.4rem 0 0;
    color: var(--text-soft);
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.8rem;
    margin: 1.6rem 0 1.5rem;
  }
  .tools .input {
    flex: 1 1 16rem;
    max-width: 26rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11.5rem, 1fr));
    gap: 1.4rem 1.1rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr); /* sans cela, un nom long élargit la colonne */
    gap: 0.2rem;
    align-content: start;
  }
  .card {
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.1rem;
    padding: 0;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .thumb {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 4 / 3;
    margin-bottom: 0.4rem;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--panel);
    color: var(--text-faint);
    transition: background var(--quick) var(--ease);
  }
  .card:hover .thumb {
    background: var(--hover);
  }
  .thumb img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .ext {
    position: absolute;
    right: 0.6rem;
    bottom: 0.45rem;
    font-size: var(--t-xs);
    font-weight: 600;
  }
  .name,
  .note span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    font-weight: 600;
  }
  .meta {
    color: var(--text-faint);
    font-size: var(--t-sm);
  }
  .note {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.15rem 0;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: var(--t-sm);
    text-align: left;
    cursor: pointer;
  }
  .note:hover span {
    color: var(--text);
    text-decoration: underline;
    text-underline-offset: 0.18em;
  }
  .empty {
    margin: 2rem 0;
    color: var(--text-soft);
  }
  .message {
    margin-top: 1.5rem;
  }
</style>
