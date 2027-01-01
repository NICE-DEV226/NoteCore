<script lang="ts">
  /**
   * “Review” page: every card, note by note. A card has no text of its own,
   * so correcting or removing it here changes the note it is written in.
   */
  import { tick } from 'svelte';
  import { get } from 'svelte/store';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import EmptyState from './EmptyState.svelte';
  import Icon from './Icon.svelte';
  import { api } from '../api/client';
  import type { CardEntry, Note } from '../api/types';
  import { cardHtml } from '../editor/card';
  import { loadKatex } from '../editor/katex';
  import type { FormulaEngine } from '../editor/markdown';
  import { display } from '../stores/display';
  import { memory, refreshReview, reviewStats, startReview } from '../stores/review';
  import { openAt } from '../stores/ui';
  import { covers, flushSave, folders, notes, selectNote, updateNote } from '../stores/workspace';
  import { cardPlace, correctQuestion, questionLine, removeCard } from '../utils/cards';
  import { folderPath, pathLabel } from '../utils/folders';
  import { formatUntil } from '../utils/format';
  import { tr, trn } from '../i18n.ts';

  /** Notes shown at once: beyond that, a filter finds faster than scrolling. */
  const STEP = 40;

  let cards = $state.raw<CardEntry[] | null>(null);
  let error = $state('');
  let query = $state('');
  let limit = $state(STEP);
  let editing = $state<{ id: string; question: string; answer: string } | null>(null);
  let removing = $state.raw<CardEntry | null>(null);

  let katex = $state.raw<FormulaEngine | null>(null);
  if ($display.latex) void loadKatex().then((m) => (katex = m)).catch(() => undefined);

  async function load(): Promise<void> {
    try {
      cards = await api.reviewCards();
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }
  // The memory map is read again after each session and each saved note.
  $effect(() => {
    void $memory;
    void load();
  });

  // The order is the one of the opening: correcting a card dates its note, the list must not jump.
  const order = new Map([...get(notes)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((n, i) => [n.id, i]));
  const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  interface Group {
    note: Note;
    place: string;
    cards: CardEntry[];
  }
  const all = $derived.by((): Group[] => {
    const byNote = new Map<string, CardEntry[]>();
    for (const c of cards ?? []) byNote.set(c.noteId, [...(byNote.get(c.noteId) ?? []), c]);
    return $notes
      .filter((n) => byNote.has(n.id))
      .map((note) => ({ note, place: pathLabel(folderPath($folders, note.folderId)), cards: byNote.get(note.id)! }))
      .sort((a, b) => (order.get(a.note.id) ?? -1) - (order.get(b.note.id) ?? -1));
  });
  const words = $derived(plain(query).split(/\s+/).filter(Boolean));
  const matches = (text: string): boolean => words.every((w) => plain(text).includes(w));
  /** A word of the note or of its folder keeps all its cards. */
  const groups = $derived(
    words.length === 0
      ? all
      : all
          .map((g) => {
            const where = `${g.note.title} ${g.place} `;
            return { ...g, cards: g.cards.filter((c) => matches(`${where}${c.front} ${c.back}`)) };
          })
          .filter((g) => g.cards.length > 0)
  );
  const found = $derived(groups.reduce((sum, g) => sum + g.cards.length, 0));
  const toReview = $derived(($reviewStats?.due ?? 0) + ($reviewStats?.new ?? 0));

  const tonight = new Date().setHours(24, 0, 0, 0);
  function when(card: CardEntry): { text: string; due: boolean } {
    if (card.state === 0) return { text: tr('New card'), due: false };
    if (Date.parse(card.due) <= tonight) return { text: tr('To review'), due: true };
    return { text: formatUntil(card.due), due: false };
  }

  function open(card: CardEntry): void {
    const note = $notes.find((n) => n.id === card.noteId);
    if (!note) return;
    openAt.set({ noteId: note.id, at: cardPlace(note.content, card) });
    void selectNote(note.id);
  }

  /** Writes the note, then reads the cards it gives. Nothing is written if the note has changed meanwhile. */
  async function change(card: CardEntry, edit: (content: string) => string | null): Promise<boolean> {
    const note = get(notes).find((n) => n.id === card.noteId);
    const content = note ? edit(note.content) : null;
    error = '';
    if (content === null) {
      error = tr('This note has just changed. The list is up to date, try again.');
    } else {
      updateNote(card.noteId, { content });
      if (!(await flushSave())) error = tr('Some changes are not saved yet.');
    }
    await load();
    void refreshReview();
    return content !== null;
  }

  async function startEditing(card: CardEntry): Promise<void> {
    // A hidden word only makes sense in its sentence: it is corrected in the note.
    if (card.kind === 'cloze') return open(card);
    editing = { id: card.id, question: card.front, answer: card.back };
    await tick();
    document.getElementById('card-question')?.focus();
  }
  async function saveEditing(event: SubmitEvent, card: CardEntry): Promise<void> {
    event.preventDefault();
    const text = editing;
    if (!text || !questionLine(text.question, text.answer)) return;
    if (await change(card, (content) => correctQuestion(content, card, text.question, text.answer))) editing = null;
  }
  async function confirmRemoval(): Promise<void> {
    const card = removing;
    removing = null;
    if (card) await change(card, (content) => removeCard(content, card));
  }
</script>

<div class="cards">
  <div class="inner">
    <header>
      <div>
        <h1>{tr('Review')}</h1>
        <p>
          {#if toReview > 0}{trn(toReview, '{n} card to go today', '{n} cards to go today')}
          {:else if $reviewStats?.nextDue}{tr('Nothing to review today. Next review {when}.', { when: formatUntil($reviewStats.nextDue) })}
          {:else}{tr('The cards written in your notes, gathered here.')}{/if}
        </p>
      </div>
      {#if toReview > 0}
        <button class="btn primary" onclick={() => void startReview()}>{tr('Start')}</button>
      {/if}
    </header>

    {#if error}<p class="error" role="alert">{error}</p>{/if}

    {#if cards && all.length > 0}
      <div class="tools">
        <input class="input" type="search" bind:value={query} oninput={() => (limit = STEP)} placeholder={tr('Filter by word, note or folder')} aria-label={tr('Filter the cards')} />
        <span class="total" role="status">{trn(found, '{n} card', '{n} cards')}</span>
      </div>
    {/if}

    {#each groups.slice(0, limit) as group (group.note.id)}
      {@const title = group.note.title || tr('Untitled')}
      <section aria-label={title}>
        <h2>
          <button class="note" onclick={() => void selectNote(group.note.id)}>
            <span class="square" data-cover={group.note.folderId ? $covers.get(group.note.folderId) : undefined}></span>
            <span class="title">{title}</span>
          </button>
          <span class="place">{group.place || tr('Unsorted')}</span>
          <button class="btn sm" aria-label={tr('Review “{name}”', { name: title })} onclick={() => void startReview({ noteId: group.note.id })}>{tr('Review')}</button>
        </h2>
        <ul>
          {#each group.cards as card (card.id)}
            {@const date = when(card)}
            <li>
              {#if editing?.id === card.id}
                <form onsubmit={(e) => void saveEditing(e, card)}>
                  <label>{tr('Question')}<input id="card-question" class="input" bind:value={editing.question} onkeydown={(e) => e.key === 'Escape' && (editing = null)} /></label>
                  <label>{tr('Answer')}<input class="input" bind:value={editing.answer} onkeydown={(e) => e.key === 'Escape' && (editing = null)} /></label>
                  <div class="buttons">
                    <button type="button" class="btn sm" onclick={() => (editing = null)}>{tr('Cancel')}</button>
                    <button class="btn primary sm" disabled={!questionLine(editing.question, editing.answer)}>{tr('Save')}</button>
                  </div>
                </form>
              {:else}
                <div class="text">
                  {#if card.kind === 'qa'}<div>{@html cardHtml(card.front, katex)}</div>{/if}
                  <div class:answer={card.kind === 'qa'}>{@html cardHtml(card.back, katex)}</div>
                </div>
                <span class="when" class:due={date.due}>{date.text}</span>
                <span class="row">
                  <button class="icon-btn sm" title={card.kind === 'qa' ? tr('Correct') : tr('Correct in the note')} aria-label={card.kind === 'qa' ? tr('Correct') : tr('Correct in the note')} onclick={() => void startEditing(card)}><Icon name="edit" size={15} /></button>
                  <button class="icon-btn sm" title={tr('Remove the card')} aria-label={tr('Remove the card')} onclick={() => (removing = card)}><Icon name="trash" size={15} /></button>
                </span>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {:else}
      {#if cards && all.length > 0}
        <p class="none">{tr('No card matches this filter.')}</p>
      {:else if cards}
        <EmptyState icon="layers" title={tr('No cards yet')} message={tr('In a note, select a word then “Card” to hide it, or write a question and its answer.')} />
      {/if}
    {/each}
    {#if groups.length > limit}
      <button class="btn more" onclick={() => (limit += STEP)}>{tr('Show more notes')}</button>
    {/if}
  </div>
</div>

{#if removing}
  <ConfirmDialog
    title={tr('Remove the card')}
    message={removing.kind === 'qa'
      ? tr('The question and its answer will be deleted from the note, and the progress of this card will be lost.')
      : tr('The sentence stays in the note, without a hidden word. The progress of this card will be lost.')}
    confirmLabel={tr('Remove')}
    onconfirm={() => void confirmRemoval()}
    oncancel={() => (removing = null)}
  />
{/if}

<style>
  .cards {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-gutter: stable;
  }
  .inner {
    max-width: 52rem;
    margin: 0 auto;
    padding: 2rem 2.25rem 3rem;
  }
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }
  h1 {
    margin: 0 0 0.25rem;
    font-family: var(--font-heading);
    font-size: var(--t-xl);
    font-weight: 700;
    letter-spacing: -0.015em;
    line-height: 1.2;
  }
  p {
    margin: 0;
    color: var(--text-soft);
  }
  .error {
    margin-top: 1rem;
    color: var(--danger);
  }
  .none {
    padding: 2rem 0;
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 1rem;
    margin: 1.5rem 0 1.25rem;
  }
  .tools .input {
    flex: 0 1 24rem;
  }
  .total {
    color: var(--text-faint);
    font-size: var(--t-sm);
  }
  section {
    padding: 0.9rem 0 1rem;
    border-top: 1px solid var(--border);
    /* Off screen, a note costs nothing to draw. */
    content-visibility: auto;
    contain-intrinsic-size: auto 12rem;
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    margin: 0 0 0.3rem;
    font-size: var(--t-md);
    font-weight: 600;
  }
  .note {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    min-width: 0;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .note:hover .title {
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
  .title,
  .place {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .place {
    flex: 1;
    min-width: 3rem;
    color: var(--text-faint);
    font-size: var(--t-sm);
    font-weight: 400;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: baseline;
    gap: 1rem;
    padding: 0.4rem 0;
  }
  .text {
    flex: 1;
    min-width: 0;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .answer {
    color: var(--text-soft);
  }
  .text :global(:is(p, ul, ol, h1, h2, h3, h4, h5, h6, blockquote)) {
    margin: 0;
    font-size: inherit;
  }
  .text :global(img) {
    max-height: 8rem;
  }
  .text :global(mark) {
    padding: 0 0.2em;
    border-radius: 3px;
    background: var(--mark-bg);
    color: inherit;
  }
  .when {
    flex-shrink: 0;
    color: var(--text-faint);
    font-size: var(--t-sm);
    font-variant-numeric: tabular-nums;
  }
  .when.due {
    color: var(--text);
    font-weight: 600;
  }
  .row {
    display: flex;
    flex-shrink: 0;
    align-self: flex-start;
    margin-top: -0.2rem;
  }
  form {
    display: grid;
    flex: 1;
    gap: 0.6rem;
    padding: 0.4rem 0;
  }
  label {
    display: grid;
    gap: 0.25rem;
    color: var(--text-soft);
    font-size: var(--t-sm);
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .more {
    margin-top: 1rem;
  }
</style>
