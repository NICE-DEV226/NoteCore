<script lang="ts">
  /**
   * Fin de séance. Les dossiers travaillés montrent les carrés d'avant la
   * séance, qui se remplissent jusqu'à leur valeur d'aujourd'hui : le résultat
   * du travail, pas une récompense inventée.
   */
  import { onMount } from 'svelte';
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import MemoryRows from './MemoryRows.svelte';
  import {
    answers,
    closeReview,
    memory,
    memoryBefore,
    refreshReview,
    reviewStats,
    reviewedNotes,
    reviewAhead,
    scope,
    scopeCounts
  } from '../stores/review';
  import { covers, folders, notes } from '../stores/workspace';
  import { ancestorIds } from '../utils/folders';
  import { formatUntil } from '../utils/format';
  import { outlook, recall } from '../utils/memory';
  import { duration } from '../utils/motion';
  import { tr, trn } from '../i18n.ts';

  /** Name of the note or folder of the session, empty for the everyday one. */
  let { about }: { about: string } = $props();
  const cards = $derived($scopeCounts ?? $reviewStats);
  /** What this session has not shown, because it is not due. */
  const ahead = $derived($scope.since ? 0 : ($scopeCounts?.ahead ?? 0));

  // Une carte neuve ou ratée revient dans la séance : seule sa dernière réponse compte.
  const last = new Map($answers.map((a) => [a.card, a.rating]));
  const answered = last.size;
  const again = [...last.values()].filter((r) => r === 1).length;
  const now = Date.now();

  const rootOf = (folderId: string): string => ancestorIds($folders, folderId).at(-1) ?? folderId;
  /** Les dossiers racine des notes révisées, quatre au plus. */
  const roots = [
    ...new Set($notes.filter((n) => n.folderId && $reviewedNotes.has(n.id)).map((n) => rootOf(n.folderId!)))
  ]
    .filter(Boolean)
    .slice(0, 4);

  function valuesOf(map: typeof $memory, root: string): Array<number | null> {
    if (!map) return [];
    return map.cards.filter((c) => c.folderId && rootOf(c.folderId) === root).map((c) => recall(map, c, now));
  }

  const progress = new Tween(0, { duration: duration(700), easing: cubicOut });
  let after = $state.raw<typeof $memory>(null);
  onMount(async () => {
    if (!answered) return;
    await refreshReview();
    after = $memory;
    await progress.set(1, { delay: duration(250) });
  });

  const percent = (values: Array<number | null>): number => Math.round(outlook(values).average * 100);
  const rows = $derived(
    roots.map((id) => {
      const from = valuesOf($memoryBefore, id);
      const to = valuesOf(after, id);
      const values = (to.length ? to : from).map((v, i) => {
        const start = from[i] ?? null;
        if (v === null || !to.length) return start;
        // Une carte apprise à l'instant part de rien : son carré apparaît.
        if (start === null) return progress.current === 0 ? null : v * progress.current;
        return start + (v - start) * progress.current;
      });
      const was = percent(from);
      const kept = percent(to.length ? to : from);
      return {
        id,
        name: $folders.find((f) => f.id === id)?.name ?? '',
        cover: $covers.get(id),
        values,
        text: was > 0 && was < kept ? tr('From {before} to {after}%', { before: was, after: kept }) : tr('{n}% remembered', { n: kept })
      };
    })
  );
</script>

<div class="done">
  <h2>
    {#if answered > 0}{tr('Session complete')}
    {:else if about}{tr('Nothing to review in “{name}”', { name: about })}
    {:else}{tr('Nothing to review right now')}{/if}
  </h2>
  {#if answered > 0}
    <p>
      {trn(answered, '{n} card reviewed', '{n} cards reviewed')}{#if again > 0}{tr(', {n} to see again', { n: again })}{/if}.
      {#if cards?.nextDue}{tr('Next review {when}.', { when: formatUntil(cards.nextDue) })}{/if}
    </p>
    {#if rows.length > 0}<div class="rows"><MemoryRows {rows} /></div>{/if}
  {:else if (cards?.total ?? 0) === 0}
    <p>
      {tr('In a note, select a word then “Card” to hide it, or write a question and its answer.')}
    </p>
  {:else if cards?.nextDue}
    <p>{tr('Next review {when}.', { when: formatUntil(cards.nextDue) })}</p>
  {/if}
  <div class="next">
    {#if ahead > 0}
      <button class="btn" onclick={() => void reviewAhead()}>
        {trn(ahead, 'Review the card that is not due', 'Review the {n} cards that are not due')}
      </button>
    {/if}
    <button class="btn primary" onclick={closeReview}>{tr('Back to notes')}</button>
  </div>
</div>

<style>
  .done {
    display: grid;
    justify-items: center;
    gap: 0.5rem;
    width: min(44rem, 100%);
    text-align: center;
  }
  h2 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 2rem;
    letter-spacing: -0.02em;
  }
  p {
    margin: 0;
    color: var(--text-soft);
    line-height: 1.5;
  }
  .rows {
    width: min(40rem, 100%);
    margin-top: 1.5rem;
  }
  .next {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.6rem;
    margin-top: 1.5rem;
  }
</style>
