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
    ...(note ? [{ scope: 'note' as const, id: note.id, label: 'Cette note', hint: note.title || 'Sans titre' }] : []),
    ...(folderId ? [{ scope: 'folder' as const, id: folderId, label: `Le dossier « ${folderName} »`, hint: `${folderCount} note${folderCount > 1 ? 's' : ''}` }] : []),
    { scope: 'all' as const, id: '', label: 'Toutes mes notes', hint: `${$notes.length} note${$notes.length > 1 ? 's' : ''}` }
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
      error = err instanceof Error ? err.message : 'Le partage a échoué.';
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
      error = err instanceof Error ? err.message : "L'envoi a échoué.";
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

<Dialog title="Partager sans connexion" onclose={close} width="36rem">
  {#if lan}
    <div class="lan">
      {#if status.state === 'downloaded'}
        <h3 class="big">Envoyé</h3>
        <p class="hint" role="status">L'autre appareil a reçu {lan.notes} note{lan.notes > 1 ? 's' : ''}. Le lien est désormais fermé.</p>
      {:else if status.state === 'expired' || status.state === 'stopped'}
        <h3 class="big">{status.state === 'expired' ? 'Lien expiré' : 'Envoi arrêté'}</h3>
        <p class="hint">Aucune donnée n'est plus partagée. Relancez un envoi pour en créer un nouveau.</p>
      {:else}
        <p class="lead">Sur l'autre appareil, <strong>scannez ce code</strong> ou ouvrez l'adresse. Les deux doivent être sur le même réseau.</p>
        <div class="qr" role="img" aria-label="Code QR du lien d'envoi">{@html qrSvg}</div>
        <ul class="urls">
          {#each lan.urls as u (u)}
            <li>
              <code>{u}</code>
              <button class="btn sm" onclick={() => void copy(u)}>{copied === u ? 'Copié' : 'Copier'}</button>
            </li>
          {/each}
        </ul>
        <p class="wait">En attente de l'autre appareil, encore <span class="timer">{mmss(remaining)}</span></p>
        <p class="hint">
          {lan.filename}, {formatBytes(lan.size)}{lan.encrypted ? ', protégé par mot de passe' : ''}. Avec NoteCore : <strong>Importer, puis Depuis un autre appareil</strong>, et recopiez l'adresse.
          Le lien ne sert qu'une fois.
        </p>
      {/if}
    </div>
  {:else}
    <section>
      <h3>Que partager ?</h3>
      <div class="choices" role="radiogroup" aria-label="Périmètre">
        {#each options as o (o.scope)}
          <button class="option" role="radio" aria-checked={scope === o.scope} onclick={() => (scope = o.scope)}>
            <strong>{o.label}</strong><small>{o.hint}</small>
          </button>
        {/each}
      </div>
    </section>

    <section>
      <h3>Format</h3>
      <div class="choices two" role="radiogroup" aria-label="Format">
        <button class="option" role="radio" aria-checked={format === 'notecore'} onclick={() => (format = 'notecore')}>
          <strong>Paquet NoteCore</strong><small>Notes, dossiers, étiquettes et fichiers joints ; réimportable à l'identique</small>
        </button>
        <button class="option" role="radio" aria-checked={format === 'markdown'} onclick={() => (format = 'markdown')}>
          <strong>Markdown (.zip)</strong><small>Lisible partout, sans NoteCore (Obsidian, éditeurs…)</small>
        </button>
      </div>
    </section>

    {#if encryptedAllowed}
      <section>
        <h3><label for="{uid}-pass">Mot de passe (facultatif)</label></h3>
        <div class="pass">
          <input
            class="input"
            id="{uid}-pass"
            type={showPass ? 'text' : 'password'}
            bind:value={passphrase}
            placeholder="Il faudra le saisir à l'import"
            autocomplete="off"
          />
          <button type="button" class="btn" onclick={() => (showPass = !showPass)}>{showPass ? 'Masquer' : 'Afficher'}</button>
        </div>
        <p class="hint">Chiffre le paquet (AES-256). Conseillé sur un Wi-Fi partagé. Il n'est jamais enregistré : perdu, le paquet est illisible.</p>
      </section>
    {/if}

    {#if error}<p class="message error" role="alert">{error}</p>{/if}
    {#if saved}
      <p class="message" role="status">Paquet enregistré : {saved.notes} note{saved.notes > 1 ? 's' : ''}{saved.attachments ? `, ${saved.attachments} fichier${saved.attachments > 1 ? 's' : ''}` : ''}{saved.encrypted ? ', protégé' : ''}.<br /><small>{saved.path}</small></p>
    {/if}
  {/if}

  {#snippet footer()}
    {#if lan}
      {#if status.state === 'waiting' || status.state === 'idle'}
        <button class="btn" onclick={() => void stopLan()}>Arrêter l'envoi</button>
      {:else}
        <button class="btn" onclick={() => { lan = null; status = { state: 'idle' }; }}>Nouvel envoi</button>
      {/if}
      <button class="btn primary" onclick={close}>Fermer</button>
    {:else}
      <button class="btn" disabled={busy} title="Lien et QR code pour un appareil du même réseau" onclick={() => void startLan()}>
        <Icon name="wifi" size={15} /> Envoyer sur le réseau local
      </button>
      <button class="btn primary" disabled={busy} title="Pour une clé USB, le Bluetooth ou un dossier partagé" onclick={() => void saveFile()}>
        <Icon name="download" size={15} /> Enregistrer un fichier…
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
