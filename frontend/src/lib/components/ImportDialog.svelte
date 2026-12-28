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
      error = err instanceof Error ? err.message : "L'import a échoué.";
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

<Dialog title="Importer des notes" onclose={close} width="33rem">
  {#if report}
    <div class="stack" role="status">
      <h3 class="big">{report.imported > 0 ? plural(report.imported, 'note importée', 'notes importées') : 'Rien de nouveau à importer'}</h3>
      <ul class="facts">
        {#if report.skipped > 0}<li>{plural(report.skipped, 'note déjà présente, ignorée', 'notes déjà présentes, ignorées')}</li>{/if}
        {#if report.renamed > 0}<li>{plural(report.renamed, 'note ajoutée à côté', 'notes ajoutées à côté')} d'une note de même titre (« (importée) »)</li>{/if}
        {#if report.foldersCreated > 0}<li>{plural(report.foldersCreated, 'dossier créé', 'dossiers créés')}</li>{/if}
        {#if report.attachments > 0}<li>{plural(report.attachments, 'fichier joint', 'fichiers joints')}</li>{/if}
        {#if report.attachmentsSkipped > 0}<li class="warn">{plural(report.attachmentsSkipped, 'fichier joint ignoré', 'fichiers joints ignorés')} (trop volumineux ou absents du paquet)</li>{/if}
      </ul>
      {#if report.titles.length}
        <p class="hint">{report.titles.join(' · ')}{report.imported > report.titles.length ? ' …' : ''}</p>
      {/if}
      <p class="hint">Vos notes existantes n'ont pas été modifiées.</p>
      <div class="end"><button class="btn primary" onclick={close}>Terminer</button></div>
    </div>
  {:else if pendingId}
    <form class="stack" onsubmit={(e) => { e.preventDefault(); void unlock(); }}>
      <p class="lead">Ce paquet est protégé. Saisissez son mot de passe.</p>
      <input class="input" type="password" bind:value={passphrase} placeholder="Mot de passe" autocomplete="off" aria-label="Mot de passe du paquet" />
      {#if wrong}<p class="message error" role="alert">Mot de passe incorrect, ou fichier altéré.</p>{/if}
      {#if error}<p class="message error" role="alert">{error}</p>{/if}
      <div class="end">
        <button type="button" class="btn" onclick={() => { void api.cancelPending(); pendingId = ''; }}>Annuler</button>
        <button type="submit" class="btn primary" disabled={busy || !passphrase}>Ouvrir</button>
      </div>
    </form>
  {:else}
    <div class="segmented" role="tablist" aria-label="Provenance">
      <button role="tab" aria-selected={tab === 'file'} class:active={tab === 'file'} onclick={() => (tab = 'file')}>Depuis un fichier</button>
      <button role="tab" aria-selected={tab === 'device'} class:active={tab === 'device'} onclick={() => (tab = 'device')}>Depuis un autre appareil</button>
    </div>
    <div class="stack">
      {#if tab === 'file'}
        <div class="actions">
          <button class="action" disabled={busy} onclick={() => void pickFile()}>
            <Icon name="upload" size={17} />
            <span><strong>Choisir un fichier…</strong><small>Paquet NoteCore (<code>.notecore</code>), archive d'export (<code>.zip</code>) ou Markdown (<code>.md</code>). Les en-têtes YAML sont reconnus.</small></span>
          </button>
          <button class="action" disabled={busy} onclick={() => void pickFolder()}>
            <Icon name="folder" size={17} />
            <span><strong>Choisir un dossier…</strong><small>Chaque <code>.md</code> devient une note, les sous-dossiers deviennent vos dossiers (coffre Obsidian, export Joplin…).</small></span>
          </button>
        </div>
      {:else}
        <p class="lead">Sur l'appareil qui envoie, lancez <strong>Partager, puis Envoyer sur le réseau local</strong>, et recopiez ici l'adresse affichée. Les deux appareils doivent être sur le même réseau ; Internet n'est pas nécessaire.</p>
        <form class="line" onsubmit={(e) => { e.preventDefault(); void receive(); }}>
          <input class="input" bind:value={url} placeholder="http://192.168.1.24:41823/s/…" aria-label="Adresse de l'envoi" spellcheck="false" autocomplete="off" />
          <button type="submit" class="btn primary" disabled={busy || !url.trim()}>{busy ? 'Réception…' : 'Recevoir'}</button>
        </form>
        <p class="hint">Seules les adresses de votre réseau local sont acceptées, jamais une adresse sur Internet.</p>
      {/if}
      {#if error}<p class="message error" role="alert">{error}</p>{/if}
      <p class="hint">Importer n'écrase rien : une note déjà présente est ignorée, une note différente de même titre est ajoutée à côté.</p>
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
