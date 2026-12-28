<script lang="ts">
  /**
   * Petite fenêtre posée sous le curseur : écrire une carte, faire un lien,
   * ou régler celui qu'on vient de désigner. Échap la ferme et rend la main
   * au texte.
   */
  import { onMount, tick } from 'svelte';
  import Icon from '../../components/Icon.svelte';
  import { questionLine } from '../../utils/cards';
  import type { Note } from '../../api/types';
  import type { Target } from './edit';
  import type { Span } from './inline';
  import { tr, trn } from '../../i18n.ts';

  export type Panel = { kind: 'card' } | { kind: 'link' } | { kind: 'span'; span: Span };

  let {
    panel,
    box,
    notes,
    onclose,
    oncard,
    onlink,
    onedit,
    onunwrap,
    onopen
  }: {
    panel: Panel;
    box: { left: number; top: number; bottom: number };
    /** Notes que l'on peut lier. */
    notes: Note[];
    onclose: (refocus: boolean) => void;
    oncard: (line: string) => void;
    onlink: (target: Target) => void;
    /** Indice d'une carte, adresse d'un lien. */
    onedit: (span: Span, value: string) => void;
    onunwrap: (span: Span) => void;
    onopen: (span: Span) => void;
  } = $props();

  let root: HTMLElement;
  let first = $state<HTMLInputElement | HTMLTextAreaElement | null>(null);
  let question = $state('');
  let answer = $state('');
  let target = $state('');
  let problem = $state('');
  let added = $state(0);
  let pos = $state('visibility:hidden');

  const span = $derived(panel.kind === 'span' ? panel.span : null);

  onMount(() => {
    target = span && span.type !== 'wiki' ? span.data : '';
    void tick().then(() => {
      const { offsetWidth: w, offsetHeight: h } = root;
      const below = box.bottom + 6 + h <= window.innerHeight - 8;
      pos = `left:${Math.max(8, Math.min(box.left, window.innerWidth - w - 8))}px;top:${below ? box.bottom + 6 : Math.max(8, box.top - h - 6)}px`;
      // Désigner un passage ne vole pas le clavier : on peut continuer à écrire.
      if (!span) void tick().then(() => first?.focus());
    });
  });

  const words = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const found = $derived.by(() => {
    const wanted = words(target);
    if (panel.kind !== 'link' || address(target)) return [];
    return notes.filter((n) => n.title.trim() && !/[[\]|]/.test(n.title) && words(n.title).includes(wanted)).slice(0, 6);
  });

  /** Adresse complète, ou `null` si ce n'en est pas une. */
  function address(text: string): string | null {
    const t = text.trim();
    if (/^(https?:\/\/|mailto:)\S+$/i.test(t)) return t;
    if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t)) return `mailto:${t}`;
    return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([/?#]\S*)?$/i.test(t) ? `https://${t}` : null;
  }

  function addCard(): void {
    const line = questionLine(question, answer);
    if (!line) {
      problem = question.trim() && answer.trim() ? tr('Remove the double braces from this text.') : tr('Write the question and the answer.');
      return;
    }
    oncard(line);
    problem = '';
    question = answer = '';
    added++;
    first?.focus();
  }

  function addLink(): void {
    const url = address(target);
    if (url) onlink({ url });
    else if (found[0]) onlink({ note: found[0].title.trim() });
    else problem = tr('Neither a web address nor one of your notes.');
  }

  function save(): void {
    if (!span) return;
    if (span.type === 'link') {
      const url = address(target);
      if (!url) return void (problem = tr('This address is not valid.'));
      onedit(span, url);
    } else onedit(span, target);
    onclose(true);
  }

  const enter =
    (act: () => void) =>
    (e: KeyboardEvent): void => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      act();
    };
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    onclose(true);
  }}
  onpointerdown={(e) => {
    if (!root.contains(e.target as Node)) onclose(false);
  }}
/>

<div class="panel" bind:this={root} style={pos} role="dialog" aria-label={panel.kind === 'card' ? tr('New card') : panel.kind === 'link' ? tr('New link') : tr('Change')}>
  {#if panel.kind === 'card'}
    <label>
      {tr('Question')}
      <textarea rows="2" bind:this={first} bind:value={question} onkeydown={enter(() => (root.querySelectorAll('textarea')[1] as HTMLElement).focus())}></textarea>
    </label>
    <label>
      {tr('Answer')}
      <textarea rows="2" bind:value={answer} onkeydown={enter(addCard)}></textarea>
    </label>
    <div class="row">
      <span class="note" role="status">{problem || (added ? trn(added, '{n} card added', '{n} cards added') : '')}</span>
      <button class="btn sm ghost" onclick={() => onclose(true)}>{tr('Close')}</button>
      <button class="btn sm primary" onclick={addCard}>{tr('Add')}</button>
    </div>
  {:else if panel.kind === 'link'}
    <label>
      {tr('Web address, or title of a note')}
      <input bind:this={first} bind:value={target} oninput={() => (problem = '')} onkeydown={enter(addLink)} />
    </label>
    {#if found.length}
      <div class="found">
        {#each found as n (n.id)}
          <button onclick={() => onlink({ note: n.title.trim() })}><Icon name="file-text" size={14} /> <span>{n.title}</span></button>
        {/each}
      </div>
    {/if}
    {#if address(target)}
      <div class="row">
        <span class="note"></span>
        <button class="btn sm primary" onclick={addLink}>{tr('Create the link')}</button>
      </div>
    {:else if problem}<span class="note" role="status">{problem}</span>{/if}
  {:else if span}
    {#if span.type === 'wiki'}
      <div class="row">
        <span class="note">{tr('Link to “{title}”', { title: span.data })}</span>
        <button class="btn sm ghost" onclick={() => onunwrap(span)}>{tr('Remove')}</button>
        <button class="btn sm" onclick={() => onopen(span)}>{tr('Open')}</button>
      </div>
    {:else if span.data.startsWith('attachment:')}
      <div class="row">
        <span class="note">{tr('Attachment')}</span>
        <button class="btn sm ghost" onclick={() => onunwrap(span)}>{tr('Remove the link')}</button>
        <button class="btn sm" onclick={() => onopen(span)}>{tr('Open')}</button>
      </div>
    {:else}
      <label>
        {span.type === 'cloze' ? tr('Hint shown while reviewing (optional)') : tr('Address')}
        <input bind:this={first} bind:value={target} oninput={() => (problem = '')} onkeydown={enter(save)} />
      </label>
      <div class="row">
        <span class="note" role="status">{problem}</span>
        <button class="btn sm ghost" onclick={() => onunwrap(span)}>{span.type === 'cloze' ? tr('Remove the card') : tr('Remove the link')}</button>
        {#if span.type === 'link'}<button class="btn sm" onclick={() => onopen(span)}>{tr('Open')}</button>{/if}
        {#if target.trim() !== span.data.trim()}<button class="btn sm primary" onclick={save}>{tr('Save')}</button>{/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .panel {
    position: fixed;
    z-index: 60;
    display: grid;
    gap: 0.6rem;
    width: 23rem;
    max-width: calc(100vw - 16px);
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    box-shadow: var(--shadow-md);
    font-size: var(--t-sm);
  }
  label {
    display: grid;
    gap: 0.3rem;
    color: var(--text-soft);
  }
  input,
  textarea {
    width: 100%;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--input-bg);
    color: var(--text);
    font: inherit;
    font-size: var(--t-md);
    line-height: 1.45;
    resize: none;
  }
  input:focus,
  textarea:focus {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .note {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-faint);
  }
  .found {
    display: grid;
    gap: 1px;
    margin: 0 -0.35rem;
  }
  .found button {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    height: 30px;
    padding: 0 0.5rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .found button:hover,
  .found button:focus-visible {
    outline: none;
    background: var(--hover);
  }
  .found span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
