<script lang="ts">
  /**
   * « Nouveau dossier » : créer d'un coup une structure de dossiers à partir d'un
   * modèle (projet, recherche, matière…), modifiable avant de valider, et
   * enregistrable comme modèle personnel. Tout ou rien ; les dossiers déjà
   * présents sont réutilisés — appliquer deux fois le même modèle est sans danger.
   */
  import { onMount } from 'svelte';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import { api } from '../api/client';
  import { applyFolderTemplate, covers, folders } from '../stores/workspace';
  import { folderPicker, templateDialog } from '../stores/ui';
  import { folderPath, pathLabel } from '../utils/folders';
  import {
    BUILTIN_TEMPLATES,
    CUSTOM_KEY_PREFIX,
    countExisting,
    decodeCustom,
    encodeCustom,
    freeCustomKey,
    MAX_CUSTOM_TEXT,
    NAME_HOLE,
    NAME_PLACEHOLDER,
    parseStructure,
    type FolderTemplate
  } from '../utils/folderTemplates';
  import type { FolderSpec } from '../api/types';
  import { tr, trn } from '../i18n.ts';

  const initial = $templateDialog;
  let parentId = $state<string | null>(initial?.parentId ?? null);
  let selected = $state<FolderTemplate>(BUILTIN_TEMPLATES[0]);
  let text = $state(BUILTIN_TEMPLATES[0].text);
  let name = $state('');
  let custom = $state<FolderTemplate[]>([]);
  let customKeys = $state<string[]>([]);
  let saveName = $state('');
  let saving = $state(false);
  let busy = $state(false);
  let error = $state('');
  let note = $state('');
  let nameEl = $state<HTMLInputElement | null>(null);

  const parentDepth = $derived(parentId ? folderPath($folders, parentId).length : 0);
  const needsName = $derived(text.search(NAME_HOLE) >= 0);
  const nameMissing = $derived(needsName && name.trim() === '');
  // Sans nom encore saisi, l'aperçu montre la structure au lieu d'une liste d'erreurs.
  const parsed = $derived(parseStructure(text, nameMissing ? tr('(folder name)') : name, 8 - parentDepth));
  const where = $derived(parentId ? pathLabel(folderPath($folders, parentId)) : tr('At the top level'));

  /** Noms (en minuscules) des enfants du dossier désigné par `path`, sous le parent choisi. */
  function siblingsOf(path: string[]): Set<string> {
    let cur: string | null = parentId;
    for (const key of path) {
      const next: { id: string } | undefined = $folders.find(
        (f) => (f.parentId ?? null) === cur && f.name.toLowerCase() === key
      );
      if (!next) return new Set();
      cur = next.id;
    }
    return new Set($folders.filter((f) => (f.parentId ?? null) === cur).map((f) => f.name.toLowerCase()));
  }
  const existing = $derived(parsed.errors.length === 0 ? countExisting(parsed.tree, siblingsOf) : 0);
  const toCreate = $derived(Math.max(0, parsed.total - existing));

  function choose(t: FolderTemplate): void {
    selected = t;
    text = t.text;
    error = '';
    note = '';
    void Promise.resolve().then(() => nameEl?.focus());
  }

  function pickParent(): void {
    folderPicker.set({
      title: tr('Create in…'),
      exclude: [],
      current: parentId,
      rootLabel: tr('Top level (no parent folder)'),
      onpick: (id) => (parentId = id)
    });
  }

  const ready = $derived(!busy && !nameMissing && parsed.errors.length === 0 && toCreate + existing > 0);

  async function create(): Promise<void> {
    if (!ready) return;
    busy = true;
    error = '';
    try {
      await applyFolderTemplate(parentId, parsed.tree);
      templateDialog.set(null);
    } catch (err) {
      error = err instanceof Error ? err.message : tr('The folders could not be created.');
    } finally {
      busy = false;
    }
  }

  async function loadCustom(): Promise<void> {
    try {
      const settings = await api.getSettings();
      const keys = Object.keys(settings).filter((k) => k.startsWith(CUSTOM_KEY_PREFIX)).sort();
      const list: FolderTemplate[] = [];
      const used: string[] = [];
      for (const k of keys) {
        const t = decodeCustom(k, settings[k]);
        if (t) {
          list.push(t);
          used.push(k);
        }
      }
      custom = list;
      customKeys = used;
    } catch {
      /* pas de modèles personnels plutôt qu'une erreur */
    }
  }

  async function saveTemplate(): Promise<void> {
    note = '';
    error = '';
    const label = saveName.trim();
    if (!label) {
      error = tr('Give your template a name.');
      return;
    }
    if (text.length > MAX_CUSTOM_TEXT) {
      error = tr('This template is too long to be saved ({max} characters at most).', { max: MAX_CUSTOM_TEXT });
      return;
    }
    const key = freeCustomKey(customKeys);
    if (!key) {
      error = tr('Six personal templates at most: delete one first.');
      return;
    }
    try {
      await api.setSetting(key, encodeCustom(label, text));
      saving = false;
      saveName = '';
      note = tr('Template “{name}” saved.', { name: label });
      await loadCustom();
    } catch (err) {
      error = err instanceof Error ? err.message : tr('The file could not be saved.');
    }
  }

  async function removeTemplate(t: FolderTemplate): Promise<void> {
    try {
      await api.setSetting(t.id, '');
      if (selected.id === t.id) choose(BUILTIN_TEMPLATES[0]);
      await loadCustom();
    } catch (err) {
      error = err instanceof Error ? err.message : tr('The template could not be deleted.');
    }
  }

  /** Aperçu : la structure lue, à plat avec son indentation. */
  function flatten(nodes: FolderSpec[], depth = 0): Array<{ name: string; depth: number }> {
    return nodes.flatMap((n) => [{ name: n.name, depth }, ...flatten(n.children ?? [], depth + 1)]);
  }
  const preview = $derived(flatten(parsed.tree));

  function close(): void {
    templateDialog.set(null);
  }

  onMount(() => {
    void loadCustom();
    nameEl?.focus();
  });
</script>

<Dialog title={tr('New folder')} onclose={close} onkey={(e) => {
  if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  void create();
}} width="46rem">
  <section>
    <h3>{tr('Template')}</h3>
    <div class="models" role="radiogroup" aria-label={tr('Template')}>
      {#each [...BUILTIN_TEMPLATES, ...custom] as t (t.id)}
        <span class="model">
          <button class="btn sm pick" role="radio" aria-checked={selected.id === t.id} title={t.hint} onclick={() => choose(t)}>{t.label}</button>
          {#if t.custom}
            <button class="icon-btn sm" aria-label={tr('Delete the template {name}', { name: t.label })} title={tr('Delete this template')} onclick={() => void removeTemplate(t)}>
              <Icon name="x" size={12} />
            </button>
          {/if}
        </span>
      {/each}
    </div>
    <p class="hint">{selected.hint}.</p>
  </section>

  <div class="grid">
    <section>
      {#if needsName}
        <h3><label for="tpl-name">{tr('Folder name')}</label></h3>
        <input class="input" id="tpl-name" bind:this={nameEl} bind:value={name} placeholder={tr('Name of the project, topic, team…')} autocomplete="off" onkeydown={(e) => e.key === 'Enter' && ready && void create()} />
      {/if}

      <h3 class="spaced">{tr('Create in')}</h3>
      <button class="input where" onclick={pickParent} title={tr('Choose the parent folder')}>
        <i class="square" data-cover={parentId ? $covers.get(parentId) : undefined}></i>
        <span>{where}</span>
        <Icon name="chevron-right" size={14} />
      </button>

      <h3 class="spaced"><label for="tpl-text">{tr('Structure')}</label></h3>
      <textarea class="input" id="tpl-text" bind:value={text} rows="8" spellcheck="false" aria-describedby="tpl-help"></textarea>
      <p class="hint" id="tpl-help">{tr('One line per folder; two more spaces, one level down.')} <code>{NAME_PLACEHOLDER}</code> {tr('is replaced with the name you type.')}</p>
    </section>

    <section>
      <h3>{tr('What will be created')}</h3>
      <div class="preview" aria-live="polite">
        {#if parsed.errors.length > 0}
          <ul class="errors" role="alert">
            {#each parsed.errors as e (e)}<li>{e}</li>{/each}
          </ul>
        {:else}
          <ul>
            {#each preview as row, i (i)}
              <li style:padding-left="{row.depth * 1.25}rem"><Icon name="folder" size={14} /> {row.name}</li>
            {/each}
          </ul>
        {/if}
      </div>
      {#if parsed.errors.length === 0 && existing > 0}
        <p class="hint">{trn(existing, '{n} folder already there, reused.', '{n} folders already there, reused.')}</p>
      {/if}
    </section>
  </div>

  {#if error}<p class="message error" role="alert">{error}</p>{/if}
  {#if note}<p class="message" role="status">{note}</p>{/if}

  {#snippet footer()}
    {#if saving}
      <input class="input" bind:value={saveName} placeholder={tr('Template name')} maxlength="30" aria-label={tr('Name of the template to save')} onkeydown={(e) => e.key === 'Enter' && void saveTemplate()} />
      <button class="btn" onclick={() => (saving = false)}>{tr('Cancel')}</button>
      <button class="btn primary" onclick={() => void saveTemplate()}>{tr('Save')}</button>
    {:else}
      <button class="btn ghost start" onclick={() => (saving = true)} title={tr('Keep this structure to use it again')}>{tr('Save as a template…')}</button>
      <button class="btn" onclick={close}>{tr('Cancel')}</button>
      <button class="btn primary" disabled={!ready} onclick={() => void create()}>
        {toCreate === 0 && existing > 0 ? tr('Open') : trn(toCreate, 'Create {n} folder', 'Create {n} folders')}
      </button>
    {/if}
  {/snippet}
</Dialog>

<style>
  .models {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-bottom: 0.5rem;
  }
  .model {
    display: inline-flex;
    align-items: center;
  }
  .pick[aria-checked='true'] {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent-text);
  }
  .grid {
    display: grid;
    grid-template-columns: 1.1fr 1fr;
    gap: 1.6rem;
    margin-top: 1.4rem;
  }
  h3.spaced {
    margin-top: 1.1rem;
  }
  h3.spaced:first-child {
    margin-top: 0;
  }
  textarea {
    resize: vertical;
    font-family: var(--font-mono);
    font-size: var(--t-sm);
    line-height: 1.5;
    tab-size: 2;
  }
  textarea + .hint {
    margin-top: 0.4rem;
  }
  .where {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    text-align: left;
    cursor: pointer;
  }
  .where:hover {
    background: var(--hover);
  }
  .where span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .preview {
    min-height: 11rem;
    max-height: 20rem;
    margin-bottom: 0.5rem;
    overflow-y: auto;
    padding: 0.8rem 1rem;
    border-radius: var(--radius);
    background: var(--panel);
  }
  .preview ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .preview li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.18rem 0;
  }
  .preview li :global(svg) {
    color: var(--text-faint);
  }
  .errors li {
    color: var(--danger);
    font-size: var(--t-sm);
    line-height: 1.4;
  }
  .message {
    margin-top: 1rem;
  }
  .start {
    margin: 0 auto 0 -0.9rem;
    color: var(--text-soft);
  }
  @media (max-width: 700px) {
    .grid {
      grid-template-columns: 1fr;
    }
  }
</style>
