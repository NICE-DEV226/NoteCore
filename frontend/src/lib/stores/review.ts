/**
 * Révision espacée (ADR-007) : statistiques, maîtrise et séance en cours.
 * Les cartes sont dérivées des notes par le backend ; ce store ne fait que
 * présenter la file d'attente et transmettre les réponses.
 */

import { get, writable } from 'svelte/store';
import { api } from '../api/client';
import type { MasteryRow, MemoryMap, ReviewCard, ReviewCounts, ReviewRating, ReviewScope, ReviewStats } from '../api/types';
import { tr } from '../i18n.ts';
import { flushSave } from './workspace';

export const reviewStats = writable<ReviewStats | null>(null);
export const mastery = writable<MasteryRow[]>([]);
/** Ce dont on se souvient, carte par carte (utils/memory.ts). */
export const memory = writable<MemoryMap | null>(null);

/** The note or folder being reviewed; empty for the everyday session. */
export const scope = writable<ReviewScope>({});
/** Its cards. Null for the everyday session, which has a daily limit: see `reviewStats`. */
export const scopeCounts = writable<ReviewCounts | null>(null);

/** Start of the session: the cards answered since then are not offered a second time. */
let startedAt = '';

/** Séance en plein écran ouverte ? */
export const reviewOpen = writable(false);
export const currentCard = writable<ReviewCard | null>(null);
export const revealed = writable(false);
export const reviewBusy = writable(false);
export const reviewError = writable<string | null>(null);

/** Réponses de la séance, dans l'ordre. */
export const answers = writable<{ card: ReviewCard['id']; rating: ReviewRating }[]>([]);
/** Notes dont une carte a été revue, et mémoire au début : le bilan compare les deux. */
export const reviewedNotes = writable<Set<string>>(new Set());
export const memoryBefore = writable<MemoryMap | null>(null);
/** La dernière réponse peut-elle être annulée ? */
export const undoable = writable(false);

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

export async function refreshReview(): Promise<void> {
  try {
    const [stats, rows, map] = await Promise.all([api.reviewStats(), api.reviewMastery(), api.reviewMemory()]);
    reviewStats.set(stats);
    mastery.set(rows);
    memory.set(map);
  } catch (err) {
    console.warn(tr('Review statistics unavailable:'), err);
  }
}

/** Rafraîchit sans bruit après une modification de note (les cartes suivent le texte). */
export function scheduleReviewRefresh(delayMs = 1500): void {
  if (refreshTimer !== null) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void refreshReview();
  }, delayMs);
}

async function loadNext(): Promise<void> {
  reviewError.set(null);
  try {
    const what = get(scope);
    const chosen = Boolean(what.noteId || what.folderId);
    const [card, counts] = await Promise.all([api.reviewNext(what), chosen ? api.reviewCount({ since: startedAt, ...what }) : null]);
    scopeCounts.set(counts);
    currentCard.set(card);
    revealed.set(false);
  } catch (err) {
    reviewError.set(err instanceof Error ? err.message : tr('The next card could not be loaded.'));
  }
}

export async function startReview(what: ReviewScope = {}): Promise<void> {
  scope.set(what);
  startedAt = what.since ?? new Date().toISOString();
  scopeCounts.set(null);
  currentCard.set(null);
  answers.set([]);
  reviewedNotes.set(new Set());
  memoryBefore.set(get(memory));
  undoable.set(false);
  reviewOpen.set(true);
  reviewBusy.set(true);
  await flushSave(); // a card written a second ago is part of the session
  await loadNext();
  reviewBusy.set(false);
}

/** Goes on with the cards of the note or folder that are not due: an exam does not wait. */
export function reviewAhead(): Promise<void> {
  return startReview({ ...get(scope), since: startedAt });
}

export function reveal(): void {
  if (get(currentCard)) revealed.set(true);
}

export async function answerCard(rating: ReviewRating): Promise<void> {
  const card = get(currentCard);
  if (!card || !get(revealed) || get(reviewBusy)) return;
  reviewBusy.set(true);
  try {
    await api.reviewAnswer(card.id, rating);
    answers.update((list) => [...list, { card: card.id, rating }]);
    reviewedNotes.update((set) => new Set(set).add(card.noteId));
    undoable.set(true);
    await loadNext();
    void refreshReview();
  } catch (err) {
    reviewError.set(err instanceof Error ? err.message : tr('Your answer could not be saved.'));
  } finally {
    reviewBusy.set(false);
  }
}

export async function undoAnswer(): Promise<void> {
  if (!get(undoable) || get(reviewBusy)) return;
  reviewBusy.set(true);
  try {
    const card = await api.reviewUndo();
    if (card) {
      currentCard.set(card);
      revealed.set(false);
      answers.update((list) => list.slice(0, -1));
    }
    undoable.set(false);
    void refreshReview();
  } catch (err) {
    reviewError.set(err instanceof Error ? err.message : tr('The answer could not be undone.'));
  } finally {
    reviewBusy.set(false);
  }
}

export function closeReview(): void {
  reviewOpen.set(false);
  currentCard.set(null);
  revealed.set(false);
  void refreshReview();
}
