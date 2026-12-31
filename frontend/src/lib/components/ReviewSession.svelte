<script lang="ts">
  /**
   * Séance de révision en plein écran. Un geste par carte, tout au clavier :
   * Espace pour retourner, 1 à 4 pour répondre, Z pour annuler, Échap pour
   * quitter. Le texte des cartes vient des notes (Markdown rendu par notre
   * moteur : échappé puis balisé, jamais de HTML entrant).
   */
  import Icon from './Icon.svelte';
  import { renderMarkdown, renderMarkdownMath, type FormulaEngine } from '../editor/markdown';
  import { loadKatex } from '../editor/katex';
  import MemorySquares from './MemorySquares.svelte';
  import SessionEnd from './SessionEnd.svelte';
  import { modal } from '../utils/modal';
  import {
    answerCard,
    answers,
    closeReview,
    currentCard,
    reveal,
    revealed,
    reviewBusy,
    reviewError,
    reviewStats,
    scope,
    scopeCounts,
    undoAnswer,
    undoable
  } from '../stores/review';
  import { display } from '../stores/display';
  import { covers, folders, notes, selectNote } from '../stores/workspace';
  import { resolveNoteByTitle } from '../wiki';
  import type { ReviewRating } from '../api/types';
  import { tr, trn } from '../i18n.ts';

  let katex = $state.raw<FormulaEngine | null>(null);
  if ($display.latex) void loadKatex().then((m) => (katex = m)).catch(() => undefined);

  /** Le marqueur de trou devient une pastille ; le reste est du Markdown rendu. */
  function html(md: string): string {
    // La carte est une phrase : ni la puce ni la case de sa ligne dans la note.
    const text = md.includes('\n')
      ? md.replace(/^(\s*[-*+]\s+)\[[ xX]\]\s+/gm, '$1')
      : md.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '');
    return (katex ? renderMarkdownMath(text, katex) : renderMarkdown(text)).replace(/\[…\]/g, '<span class="blank">&nbsp;&nbsp;&nbsp;&nbsp;</span>');
  }

  const card = $derived($currentCard);
  const folderId = $derived($notes.find((n) => n.id === card?.noteId)?.folderId);
  const isCloze = $derived(card?.kind === 'cloze');
  const frontHtml = $derived(card ? html(card.front) : '');
  const backHtml = $derived(card ? html(card.back) : '');
  /** The note or folder picked for this session; empty for the everyday one. */
  const about = $derived(
    $scope.noteId
      ? $notes.find((n) => n.id === $scope.noteId)?.title || tr('Untitled')
      : ($folders.find((f) => f.id === $scope.folderId)?.name ?? '')
  );
  const remaining = $derived.by(() => {
    const cards = $scopeCounts ?? $reviewStats;
    if (!cards) return 0;
    return cards.due + cards.new + ($scope.since ? ($scopeCounts?.ahead ?? 0) : 0);
  });

  /** Un carré par carte de la séance : il se remplit à la réponse, à moitié si la carte reviendra. */
  const track = $derived([...$answers.map((a) => (a.rating === 1 ? 0.7 : 1)), ...Array<null>(remaining).fill(null)]);

  const RATINGS: Array<{ value: ReviewRating; label: string; key: string; interval: 'again' | 'hard' | 'good' | 'easy' }> = [
    { value: 1, label: tr('Again'), key: '1', interval: 'again' },
    { value: 2, label: tr('Hard'), key: '2', interval: 'hard' },
    { value: 3, label: tr('Good'), key: '3', interval: 'good' },
    { value: 4, label: tr('Easy'), key: '4', interval: 'easy' }
  ];

  function openNote(): void {
    const id = card?.noteId;
    closeReview();
    if (id) void selectNote(id);
  }

  /** Un lien vers une note quitte la séance, comme le titre de la carte. */
  function onLink(e: MouseEvent): void {
    const title = (e.target as HTMLElement).closest<HTMLElement>('.md-wikilink')?.dataset.wikilink;
    if (!title) return;
    e.preventDefault();
    const target = resolveNoteByTitle(title, $notes);
    if (!target) return;
    closeReview();
    void selectNote(target.id);
  }

  const behave = modal(closeReview, (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      void undoAnswer();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' || e.key === 'Enter') {
      // Un bouton focalisé garde son comportement : pas de double action.
      if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return;
      e.preventDefault();
      if (!$revealed) reveal();
    } else if ($revealed && e.key >= '1' && e.key <= '4') {
      e.preventDefault();
      void answerCard(Number(e.key) as ReviewRating);
    } else if (e.key.toLowerCase() === 'z') {
      e.preventDefault();
      void undoAnswer();
    }
  });
</script>

<div class="session" role="dialog" aria-modal="true" aria-label={tr('Review session')} tabindex="-1" {@attach behave}>
  <header>
    <button class="icon-btn" title={tr('Leave the session (Esc)')} aria-label={tr('Leave the session')} onclick={closeReview}>
      <Icon name="x" size={18} />
    </button>
    <div class="progress" aria-live="polite">
      {#if card}
        {#if about}<span class="about">{about}</span>{/if}
        <span class="track" style:--n={track.length}><MemorySquares values={track} /></span>
        <span>{trn(remaining, '{n} card to go', '{n} cards to go')}</span>
      {/if}
    </div>
    <button
      class="icon-btn"
      title={tr('Undo the last answer (Z)')}
      aria-label={tr('Undo the last answer')}
      disabled={!$undoable || $reviewBusy}
      onclick={() => void undoAnswer()}
    >
      <Icon name="undo" size={17} />
    </button>
  </header>

  <main>
    {#if $reviewError}
      <p class="message error" role="alert">{$reviewError}</p>
    {/if}

    {#if card}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <article class="card" onclick={onLink}>
        <button class="source" onclick={openNote} title={tr('Leave the session and open this note')}>
          <i class="square" data-cover={folderId ? $covers.get(folderId) : undefined}></i>
          <span>{card.noteTitle || tr('Untitled')}</span>
        </button>
        {#if isCloze}
          <div class="text">{@html $revealed ? backHtml : frontHtml}</div>
        {:else}
          <div class="text question">{@html frontHtml}</div>
          {#if $revealed}
            <hr />
            <div class="text answer">{@html backHtml}</div>
          {/if}
        {/if}
      </article>

      {#if !$revealed}
        <button class="btn primary reveal" onclick={reveal}>
          {tr('Show the answer')}
          <kbd>{tr('Space')}</kbd>
        </button>
      {:else}
        <div class="rates" role="group" aria-label={tr('Your answer')}>
          {#each RATINGS as r (r.value)}
            <button class="rate" disabled={$reviewBusy} onclick={() => void answerCard(r.value)}>
              <kbd>{r.key}</kbd>
              <strong>{r.label}</strong>
              <small>{card.intervals[r.interval]}</small>
            </button>
          {/each}
        </div>
      {/if}
    {:else if !$reviewBusy}
      <SessionEnd {about} />
    {/if}
  </main>
</div>

<style>
  .session {
    position: fixed;
    inset: 0;
    z-index: 110;
    display: flex;
    flex-direction: column;
    background: var(--panel);
    outline: none;
    animation: fade-in var(--quick) var(--ease);
  }
  header {
    display: grid;
    grid-template-columns: 30px 1fr 30px;
    align-items: center;
    padding: 0.8rem 1rem;
  }
  .progress {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.9rem;
    color: var(--text-soft);
    font-size: var(--t-sm);
    font-variant-numeric: tabular-nums;
  }
  .about {
    overflow: hidden;
    max-width: 16rem;
    color: var(--text);
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .track {
    display: grid;
    width: min(var(--n) * 15px, 24rem, 40vw);
    height: 15px;
    color: var(--accent-text);
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.4rem;
    padding: 0 1.5rem 3rem;
    overflow-y: auto;
  }

  /* La fiche : blanche, posée sur le bureau, avec son dossier en tête. */
  .card {
    display: flex;
    flex-direction: column;
    width: min(42rem, 100%);
    min-height: 17rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    font-family: var(--editor-font);
    font-size: calc(var(--editor-font-size) * 1.2);
    line-height: 1.6;
  }
  .source {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.7rem 1.4rem;
    border: none;
    border-bottom: 1px solid var(--border);
    background: transparent;
    color: var(--text-soft);
    font-family: var(--font-ui);
    font-size: var(--t-sm);
    text-align: left;
    cursor: pointer;
  }
  .source span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .source:hover span {
    color: var(--text);
    text-decoration: underline;
    text-underline-offset: 0.18em;
  }
  .text {
    padding: 0 2.2rem;
  }
  .text:first-of-type {
    margin-top: auto;
    padding-top: 1.4rem;
  }
  .text:last-of-type {
    margin-bottom: auto;
    padding-bottom: 1.6rem;
  }
  .text :global(p) {
    margin: 0.4em 0;
  }
  .text :global(ul),
  .text :global(ol) {
    margin: 0.3em 0;
    padding-left: 1.3em;
  }
  .text :global(code) {
    padding: 0.05em 0.35em;
    border-radius: 5px;
    background: var(--code-bg);
    font-family: var(--font-mono);
    font-size: 0.85em;
  }
  .text :global(a) {
    color: var(--accent-text);
    text-decoration-thickness: 1px;
    text-underline-offset: 0.18em;
  }
  .text :global(.md-wikilink) {
    text-decoration-style: dotted;
  }
  /* Le trou : un espace à compléter, puis la réponse mise en évidence. */
  .text :global(.blank) {
    display: inline-block;
    min-width: 4.5em;
    margin: 0 0.1em;
    border-bottom: 2px solid var(--signal-line);
    background: var(--mark-bg);
    vertical-align: baseline;
  }
  .text :global(mark) {
    padding: 0 0.2em;
    border-radius: 3px;
    background: var(--mark-bg);
    color: inherit;
  }
  .question {
    font-weight: 600;
  }
  hr {
    width: calc(100% - 4.4rem);
    margin: 0.9rem auto;
    border: none;
    border-top: 1px solid var(--border);
  }

  .reveal {
    height: 44px;
    padding: 0 1.4rem;
  }
  .reveal kbd {
    border-color: oklch(1 0 0 / 0.35);
    background: transparent;
    color: inherit;
  }

  .rates {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.5rem;
    width: min(42rem, 100%);
  }
  .rate {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    column-gap: 0.7rem;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .rate:hover:not(:disabled) {
    background: var(--hover);
  }
  .rate:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .rate kbd {
    grid-row: span 2;
  }
  .rate strong {
    font-weight: 600;
  }
  .rate small {
    color: var(--text-soft);
    font-size: var(--t-sm);
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 640px) {
    .rates {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .text {
      padding: 0 1.2rem;
    }
  }
</style>
