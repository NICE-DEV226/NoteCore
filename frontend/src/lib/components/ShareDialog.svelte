<script lang="ts">
  /**
   * Partager des notes SANS connexion Internet (ADR-008). Deux façons :
   * – enregistrer un paquet (clé USB, Bluetooth, dossier partagé, messagerie
   *   locale…) ;
   * – l'envoyer directement à un autre appareil du même réseau (Wi-Fi, point
   *   d'accès, partage de connexion) : lien et QR code, un seul téléchargement.
   */
  import qrcode from 'qrcode-generator';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import { api } from '../api/client';
  import type { LanShare, ShareFormat, ShareSaved, ShareScope, ShareStatus } from '../api/types';
  import { shareDialog } from '../stores/ui';
  import { currentView, folders, notes, selectedNote } from '../stores/workspace';
  import { formatBytes } from '../stores/files';
  import { tr, trn } from '../i18n.ts';

  const uid = $props.id();
  const initial = $shareDialog;
  let scope = $state<ShareScope>(initial?.scope ?? 'all');
  let format = $state<ShareFormat>('notecore');
  let passphrase = $state('');
  let showPass = $state(false);
  let busy = $state(false);
  let error = $state('');
  let saved = $state<ShareSaved | null>(null);
  let lan = $state<LanShare | null>(null);
  let status = $state<ShareStatus>({ state: 'idle' });
  let remaining = $state(0);
  let copied = $state('');

  const note = $derived($selectedNote);
  const folderId = $derived(
    $currentView.kind === 'folder' ? $currentView.folderId : (note?.folderId ?? null)
  );
  const folderName = $derived($folders.find((f) => f.id === folderId)?.name ?? '');
  const folderCount = $derived(folderId ? $notes.filter((n) => n.folderId === folderId).length : 0);

  const options = $derived<Array<{ scope: ShareScope; id: string; label: string; hint: string }>>([
    ...(note ? [{ scope: 'note' as const, id: note.id, label: tr('This note'), hint: note.title || tr('Untitled') }] : []),
    ...(folderId ? [{ scope: 'folder' as const, id: folderId, label: tr('The folder “{name}”', { name: folderName }), hint: trn(folderCount, '{n} note', '{n} notes') }] : []),
    { scope: 'all' as const, id: '', label: tr('All my notes'), hint: trn($notes.length, '{n} note', '{n} notes') }
  ]);
  const chosen = $derived(options.find((o) => o.scope === scope) ?? options[options.length - 1]);

  // Une sélection impossible (note fermée entre-temps) retombe sur « Toutes ».
  $effect(() => {
    if (!options.some((o) => o.scope === scope)) scope = 'all';
  });

  const encryptedAllowed = $derived(format === 'notecore');
  const qrSvg = $derived.by(() => {
    const url = lan?.urls[0];
    if (!url) return '';
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  });

  function payload() {
    return { scope, id: chosen?.id ?? '', format, passphrase: encryptedAllowed ? passphrase : '' };
  }

  function close(): void {
    if (lan && status.state === 'waiting') void api.shareStop().catch(() => undefined);
    shareDialog.set(null);
  }

  async function saveFile(): Promise<void> {
    busy = true;
    error = '';
    saved = null;
    try {
      const r = await api.shareToFile(payload());
      if (r.saved) saved = r;
    } catch (err) {
      error = err instanceof Error ? err.message : tr('Sharing failed.');
    } finally {
      busy = false;
    }
  }

  async function startLan(): Promise<void> {
    busy = true;
    error = '';
    try {
      lan = await api.shareStart(payload());
      status = { state: 'waiting' };
    } catch (err) {
      error = err instanceof Error ? err.message : tr('Sending failed.');
    } finally {
      busy = false;
    }
  }

  async function stopLan(): Promise<void> {
    await api.shareStop().catch(() => undefined);
    status = { state: 'stopped' };
  }

  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      copied = text;
      setTimeout(() => (copied = ''), 1600);
    } catch {
      /* le lien reste sélectionnable */
    }
  }

  // Suivi de l'envoi : état du serveur et compte à rebours.
  $effect(() => {
    if (!lan) return;
    const expires = new Date(lan.expiresAt).getTime();
    const tick = setInterval(async () => {
      remaining = Math.max(0, Math.round((expires - Date.now()) / 1000));
      if (status.state === 'waiting' || status.state === 'idle') {
        try {
          status = await api.shareStatus();
        } catch {
          /* on réessaie au prochain tour */
        }
      }
    }, 1000);
    remaining = Math.max(0, Math.round((expires - Date.now()) / 1000));
    return () => clearInterval(tick);
  });

  const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
</script>

<Dialog title={tr('Share offline')} onclose={close} width="36rem">
  {#if lan}
    <div class="lan">
      {#if status.state === 'downloaded'}
        <h3 class="big">{tr('Sent')}</h3>
        <p class="hint" role="status">{trn(lan.notes, 'The other device received {n} note. The link is now closed.', 'The other device received {n} notes. The link is now closed.')}</p>
      {:else if status.state === 'expired' || status.state === 'stopped'}
        <h3 class="big">{status.state === 'expired' ? tr('Link expired') : tr('Sending stopped')}</h3>
        <p class="hint">{tr('Nothing is shared any more. Send again to create a new link.')}</p>
      {:else}
        <p class="lead">{tr('On the other device,')} <strong>{tr('scan this code')}</strong> {tr('or open the address. Both must be on the same network.')}</p>
        <div class="qr" role="img" aria-label={tr('QR code of the link')}>{@html qrSvg}</div>
        <ul class="urls">
          {#each lan.urls as u (u)}
            <li>
              <code>{u}</code>
              <button class="btn sm" onclick={() => void copy(u)}>{copied === u ? tr('Copied') : tr('Copy')}</button>
            </li>
          {/each}
        </ul>
        <p class="wait">{tr('Waiting for the other device, still')} <span class="timer">{mmss(remaining)}</span></p>
        <p class="hint">
          {lan.filename}, {formatBytes(lan.size)}{lan.encrypted ? tr(', protected by a password') : ''}. {tr('With NoteCore:')} <strong>{tr('Import, then From another device')}</strong>{tr(', and copy the address. The link works only once.')}
        </p>
      {/if}
    </div>
  {:else}
    <section>
      <h3>{tr('What to share?')}</h3>
      <div class="choices" role="radiogroup" aria-label={tr('Scope')}>
        {#each options as o (o.scope)}
          <button class="option" role="radio" aria-checked={scope === o.scope} onclick={() => (scope = o.scope)}>
            <strong>{o.label}</strong><small>{o.hint}</small>
          </button>
        {/each}
      </div>
    </section>

    <section>
      <h3>{tr('Format')}</h3>
      <div class="choices two" role="radiogroup" aria-label={tr('Format')}>
        <button class="option" role="radio" aria-checked={format === 'notecore'} onclick={() => (format = 'notecore')}>
          <strong>{tr('NoteCore package')}</strong><small>{tr('Notes, folders, tags and attachments; imports back exactly as it was')}</small>
        </button>
        <button class="option" role="radio" aria-checked={format === 'markdown'} onclick={() => (format = 'markdown')}>
          <strong>Markdown (.zip)</strong><small>{tr('Readable anywhere, without NoteCore')}</small>
        </button>
      </div>
    </section>

    {#if encryptedAllowed}
      <section>
        <h3><label for="{uid}-pass">{tr('Password (optional)')}</label></h3>
        <div class="pass">
          <input
            class="input"
            id="{uid}-pass"
            type={showPass ? 'text' : 'password'}
            bind:value={passphrase}
            placeholder={tr('It will be asked for on import')}
            autocomplete="off"
          />
          <button type="button" class="btn" onclick={() => (showPass = !showPass)}>{showPass ? tr('Hide') : tr('Show')}</button>
        </div>
        <p class="hint">{tr('Encrypts the package (AES-256). Recommended on shared Wi-Fi. It is never stored: if you lose it, the package cannot be read.')}</p>
      </section>
    {/if}

    {#if error}<p class="message error" role="alert">{error}</p>{/if}
    {#if saved}
      <p class="message" role="status">{trn(saved.notes, 'Package saved: {n} note', 'Package saved: {n} notes')}{saved.attachments ? trn(saved.attachments, ', {n} file', ', {n} files') : ''}{saved.encrypted ? tr(', protected') : ''}.<br /><small>{saved.path}</small></p>
    {/if}
  {/if}

  {#snippet footer()}
    {#if lan}
      {#if status.state === 'waiting' || status.state === 'idle'}
        <button class="btn" onclick={() => void stopLan()}>{tr('Stop sending')}</button>
      {:else}
        <button class="btn" onclick={() => { lan = null; status = { state: 'idle' }; }}>{tr('New transfer')}</button>
      {/if}
      <button class="btn primary" onclick={close}>{tr('Close')}</button>
    {:else}
      <button class="btn" disabled={busy} title={tr('Link and QR code for a device on the same network')} onclick={() => void startLan()}>
        <Icon name="wifi" size={15} /> {tr('Send over the local network')}
      </button>
      <button class="btn primary" disabled={busy} title={tr('For a USB stick, Bluetooth or a shared folder')} onclick={() => void saveFile()}>
        <Icon name="download" size={15} /> {tr('Save a file…')}
      </button>
    {/if}
  {/snippet}
</Dialog>

<style>
  section + section {
    margin-top: 1.4rem;
  }
  .choices {
    display: grid;
    gap: 0.5rem;
  }
  .choices.two {
    grid-template-columns: 1fr 1fr;
  }
  .pass {
    display: flex;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }
  .message {
    margin-top: 1rem;
  }
  .message small {
    color: var(--text-soft);
    overflow-wrap: anywhere;
  }
  .lan {
    display: grid;
    justify-items: center;
    gap: 0.9rem;
    text-align: center;
  }
  .big {
    margin: 0.6rem 0 0;
    font-size: var(--t-lg);
  }
  .lead {
    margin: 0;
    max-width: 26rem;
    color: var(--text-soft);
    line-height: 1.5;
  }
  .qr {
    width: 13rem;
    padding: 0.4rem;
    border-radius: var(--radius);
    background: white;
    box-shadow: 0 0 0 1px var(--border);
  }
  .qr :global(svg) {
    display: block;
    width: 100%;
    height: auto;
  }
  .urls {
    display: grid;
    gap: 0.4rem;
    width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .urls li {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.3rem 0.3rem 0.3rem 0.8rem;
    border-radius: var(--radius);
    background: var(--code-bg);
  }
  .urls code {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    padding: 0;
    background: none;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: all;
  }
  .wait {
    margin: 0;
    font-weight: 600;
  }
  .timer {
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 560px) {
    .choices.two {
      grid-template-columns: 1fr;
    }
  }
</style>
