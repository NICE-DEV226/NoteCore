<script lang="ts">
  /**
   * Séance de révision en plein écran. Un geste par carte, tout au clavier :
   * Espace pour retourner, 1 à 4 pour répondre, Z pour annuler, Échap pour
   * quitter. Le texte des cartes vient des notes (Markdown rendu par notre
   * moteur : échappé puis balisé, jamais de HTML entrant).
   */
  import Icon from './Icon.svelte';
  import { renderMarkdown } from '../editor/markdown';
  import { formatUntil } from '../utils/format';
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
    undoAnswer,
    undoable
  } from '../stores/review';
  import { covers, notes, selectNote } from '../stores/workspace';
  import type { ReviewRating } from '../api/types';

  /** Le marqueur de trou devient une pastille ; le reste est du Markdown rendu. */
  function html(md: string): string {
    return renderMarkdown(md).replace(/\[…\]/g, '<span class="blank">&nbsp;&nbsp;&nbsp;&nbsp;</span>');
  }

  const card = $derived($currentCard);
  const folderId = $derived($notes.find((n) => n.id === card?.noteId)?.folderId);
  const isCloze = $derived(card?.kind === 'cloze');
  const frontHtml = $derived(card ? html(card.front) : '');
  const backHtml = $derived(card ? html(card.back) : '');
  const remaining = $derived(($reviewStats?.due ?? 0) + ($reviewStats?.new ?? 0));

  const again = $derived($answers.filter((r) => r === 1).length);

  const RATINGS: Array<{ value: ReviewRating; label: string; key: string; interval: 'again' | 'hard' | 'good' | 'easy' }> = [
    { value: 1, label: 'À revoir', key: '1', interval: 'again' },
    { value: 2, label: 'Difficile', key: '2', interval: 'hard' },
    { value: 3, label: 'Bien', key: '3', interval: 'good' },
    { value: 4, label: 'Facile', key: '4', interval: 'easy' }
  ];

  function openNote(): void {
    const id = card?.noteId;
    closeReview();
    if (id) void selectNote(id);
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

<div class="session" role="dialog" aria-modal="true" aria-label="Séance de révision" tabindex="-1" {@attach behave}>
  <header>
    <button class="icon-btn" title="Quitter la séance (Échap)" aria-label="Quitter la séance" onclick={closeReview}>
      <Icon name="x" size={18} />
    </button>
    <div class="progress" aria-live="polite">
      {#if card}
        <span class="bar" aria-hidden="true"><i style:width="{(100 * $answers.length) / Math.max(1, $answers.length + remaining)}%"></i></span>
        <span>{remaining} carte{remaining > 1 ? 's' : ''} à voir</span>
      {/if}
    </div>
    <button
      class="icon-btn"
      title="Annuler la dernière réponse (Z)"
      aria-label="Annuler la dernière réponse"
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
      <article class="card">
        <button class="source" onclick={openNote} title="Quitter la séance et ouvrir cette note">
          <i class="square" data-cover={folderId ? $covers.get(folderId) : undefined}></i>
          <span>{card.noteTitle || 'Sans titre'}</span>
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
          Afficher la réponse
          <kbd>Espace</kbd>
        </button>
      {:else}
        <div class="rates" role="group" aria-label="Votre réponse">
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
      <div class="done">
        <h2>{$answers.length > 0 ? 'Séance terminée' : 'Rien à réviser pour l’instant'}</h2>
        {#if $answers.length > 0}
          <p class="sum">
            {$answers.length} carte{$answers.length > 1 ? 's' : ''} revue{$answers.length > 1 ? 's' : ''}{#if again > 0}, dont {again} à revoir{/if}.
          </p>
        {:else if ($reviewStats?.total ?? 0) === 0}
          <p class="sum">
            Écrivez une carte dans une note : <code>{'{{c1::mot caché}}'}</code> ou
            <code>Question :: Réponse</code>.
          </p>
        {/if}
        {#if $reviewStats?.nextDue}
          <p class="next">Prochaine révision {formatUntil($reviewStats.nextDue)}.</p>
        {/if}
        <button class="btn primary" onclick={closeReview}>Retour aux notes</button>
      </div>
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
  .bar {
    width: min(16rem, 30vw);
    height: 4px;
    overflow: hidden;
    border-radius: 2px;
    background: var(--border);
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.2s var(--ease);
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

  /* La fiche : blanche, posée sur le bureau, avec sa matière en tête. */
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
  /* Le trou : un espace à compléter, puis la réponse mise en évidence. */
  .text :global(.blank) {
    display: inline-block;
    min-width: 4.5em;
    margin: 0 0.1em;
    border-bottom: 2px solid var(--accent-text);
    background: var(--accent-soft);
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

  .done {
    display: grid;
    justify-items: center;
    gap: 0.5rem;
    max-width: 30rem;
    text-align: center;
  }
  .done h2 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 2rem;
    letter-spacing: -0.03em;
  }
  .done p {
    margin: 0;
    color: var(--text-soft);
    line-height: 1.5;
  }
  .done code {
    padding: 0.05em 0.4em;
    border-radius: 4px;
    background: var(--code-bg);
    font-family: var(--font-mono);
    font-size: 0.9em;
  }
  .done .btn {
    margin-top: 1rem;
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
