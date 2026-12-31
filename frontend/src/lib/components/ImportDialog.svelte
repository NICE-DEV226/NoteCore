<script lang="ts">
  /**
   * Importer des notes : depuis un fichier (paquet NoteCore, archive ou fichier
   * Markdown) ou depuis un autre appareil du réseau local. Rien n'est jamais
   * écrasé : une note déjà présente est ignorée, une note différente de même
   * titre est ajoutée à côté.
   */
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import { api } from '../api/client';
  import type { ImportReport, ImportResult } from '../api/types';
  import { importOpen } from '../stores/ui';
  import { reloadData } from '../stores/workspace';
  import { refreshAttachmentIndex } from '../stores/files';
  import { tr } from '../i18n.ts';

  let tab = $state<'file' | 'device'>('file');
  let url = $state('');
  let passphrase = $state('');
  let pendingId = $state('');
  let wrong = $state(false);
  let busy = $state(false);
  let error = $state('');
  let report = $state<ImportReport | null>(null);

  function close(): void {
    if (pendingId) void api.cancelPending().catch(() => undefined);
    importOpen.set(false);
  }

  async function handle(run: () => Promise<ImportResult>): Promise<void> {
    busy = true;
    error = '';
    try {
      const r = await run();
      if (r.cancelled) return;
      if (r.needsPassphrase) {
        pendingId = r.pendingId;
        wrong = r.wrongPassphrase;
        passphrase = '';
        return;
      }
      pendingId = '';
      wrong = false;
      report = r.report;
      await reloadData();
      void refreshAttachmentIndex();
    } catch (err) {
      error = err instanceof Error ? err.message : tr('The import failed.');
    } finally {
      busy = false;
    }
  }

  const pickFile = () => handle(() => api.importFromFile());
  const pickFolder = () => handle(() => api.importMarkdownFolder());
  const receive = () => handle(() => api.importFromUrl(url));
  const unlock = () => handle(() => api.importPending(pendingId, passphrase));

  const plural = (n: number, one: string, many: string): string => `${n} ${n > 1 ? many : one}`;
</script>

<Dialog title={tr('Import notes')} onclose={close} width="33rem">
  {#if report}
    <div class="stack" role="status">
      <h3 class="big">{report.imported > 0 ? plural(report.imported, tr('note imported'), tr('notes imported')) : tr('Nothing new to import')}</h3>
      <ul class="facts">
        {#if report.skipped > 0}<li>{plural(report.skipped, tr('note already there, skipped'), tr('notes already there, skipped'))}</li>{/if}
        {#if report.renamed > 0}<li>{plural(report.renamed, tr('note added next to one with the same title'), tr('notes added next to ones with the same title'))}</li>{/if}
        {#if report.foldersCreated > 0}<li>{plural(report.foldersCreated, tr('folder created'), tr('folders created'))}</li>{/if}
        {#if report.attachments > 0}<li>{plural(report.attachments, tr('attachment'), tr('attachments'))}</li>{/if}
        {#if report.attachmentsSkipped > 0}<li class="warn">{plural(report.attachmentsSkipped, tr('attachment skipped'), tr('attachments skipped'))} {tr('(too large, or missing from the package)')}</li>{/if}
      </ul>
      {#if report.titles.length}
        <p class="hint">{report.titles.join(' · ')}{report.imported > report.titles.length ? ' …' : ''}</p>
      {/if}
      <p class="hint">{tr('Your existing notes were not changed.')}</p>
      <div class="end"><button class="btn primary" onclick={close}>{tr('Done')}</button></div>
    </div>
  {:else if pendingId}
    <form class="stack" onsubmit={(e) => { e.preventDefault(); void unlock(); }}>
      <p class="lead">{tr('This package is protected. Enter its password.')}</p>
      <input class="input" type="password" bind:value={passphrase} placeholder={tr('Password')} autocomplete="off" aria-label={tr('Package password')} {@attach (el) => el.focus()} />
      {#if wrong}<p class="message error" role="alert">{tr('Wrong password, or damaged file.')}</p>{/if}
      {#if error}<p class="message error" role="alert">{error}</p>{/if}
      <div class="end">
        <button type="button" class="btn" onclick={() => { void api.cancelPending(); pendingId = ''; }}>{tr('Cancel')}</button>
        <button type="submit" class="btn primary" disabled={busy || !passphrase}>{tr('Open')}</button>
      </div>
    </form>
  {:else}
    <div class="segmented" role="tablist" aria-label={tr('Source')}>
      <button role="tab" aria-selected={tab === 'file'} class:active={tab === 'file'} onclick={() => (tab = 'file')}>{tr('From a file')}</button>
      <button role="tab" aria-selected={tab === 'device'} class:active={tab === 'device'} onclick={() => (tab = 'device')}>{tr('From another device')}</button>
    </div>
    <div class="stack">
      {#if tab === 'file'}
        <div class="actions">
          <button class="action" disabled={busy} onclick={() => void pickFile()}>
            <Icon name="upload" size={17} />
            <span><strong>{tr('Choose a file…')}</strong><small>{tr('NoteCore package (')}<code>.notecore</code>{tr('), export archive (')}<code>.zip</code>{tr(') or Markdown (')}<code>.md</code>{tr('). YAML headers are recognized.')}</small></span>
          </button>
          <button class="action" disabled={busy} onclick={() => void pickFolder()}>
            <Icon name="folder" size={17} />
            <span><strong>{tr('Choose a folder…')}</strong><small>{tr('Each')} <code>.md</code> {tr('becomes a note, and subfolders become your folders (Obsidian vault, Joplin export…).')}</small></span>
          </button>
        </div>
      {:else}
        <p class="lead">{tr('On the sending device, choose')} <strong>{tr('Share, then Send over the local network')}</strong>{tr(', and copy the address it shows here. Both devices must be on the same network; the Internet is not needed.')}</p>
        <form class="line" onsubmit={(e) => { e.preventDefault(); void receive(); }}>
          <input class="input" bind:value={url} placeholder="http://192.168.1.24:41823/s/…" aria-label={tr('Address of the transfer')} spellcheck="false" autocomplete="off" />
          <button type="submit" class="btn primary" disabled={busy || !url.trim()}>{busy ? tr('Receiving…') : tr('Receive')}</button>
        </form>
        <p class="hint">{tr('Only addresses on your local network are accepted, never an Internet address.')}</p>
      {/if}
      {#if error}<p class="message error" role="alert">{error}</p>{/if}
      <p class="hint">{tr('Importing overwrites nothing: a note you already have is skipped, and a different note with the same title is added next to it.')}</p>
    </div>
  {/if}
</Dialog>

<style>
  .stack {
    display: grid;
    gap: 0.9rem;
  }
  .segmented {
    margin-bottom: 1rem;
  }
  .lead {
    margin: 0;
    color: var(--text-soft);
    line-height: 1.55;
  }
  .line {
    display: flex;
    gap: 0.5rem;
  }
  .end {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .big {
    margin: 0;
    font-size: var(--t-lg);
  }
  .facts {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--text-soft);
  }
  .warn {
    color: var(--warning);
  }
</style>
