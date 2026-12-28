<script lang="ts">
  /**
   * Fin de séance. Les cahiers travaillés montrent les carrés d'avant la
   * séance, qui se remplissent jusqu'à leur valeur d'aujourd'hui : le résultat
   * du travail, pas une récompense inventée.
   */
  import { onMount } from 'svelte';
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import Notebook from './Notebook.svelte';
  import { answers, closeReview, memory, memoryBefore, refreshReview, reviewStats, reviewedNotes } from '../stores/review';
  import { covers, folders, notes } from '../stores/workspace';
  import { ancestorIds } from '../utils/folders';
  import { formatUntil } from '../utils/format';
  import { outlook, recall } from '../utils/memory';
  import { duration } from '../utils/motion';

  const answered = $answers.length;
  const again = $answers.filter((r) => r === 1).length;
  const now = Date.now();
  const s = (n: number): string => (n > 1 ? 's' : '');

  const rootOf = (folderId: string): string => ancestorIds($folders, folderId).at(-1) ?? folderId;
  /** Les matières des notes révisées, quatre au plus. */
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
  const shelf = $derived(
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
      return {
        id,
        name: $folders.find((f) => f.id === id)?.name ?? '',
        values,
        was: percent(from),
        kept: percent(to.length ? to : from)
      };
    })
  );
</script>

<div class="done">
  <h2>{answered > 0 ? 'Séance terminée' : 'Rien à réviser pour l’instant'}</h2>
  {#if answered > 0}
    <p>
      {answered} carte{s(answered)} revue{s(answered)}{#if again > 0}, dont {again} à revoir{/if}.
      {#if $reviewStats?.nextDue}Prochaine révision {formatUntil($reviewStats.nextDue)}.{/if}
    </p>
    {#if shelf.length > 0}
      <div class="shelf">
        {#each shelf as n (n.id)}
          <Notebook name={n.name} cover={$covers.get(n.id)} values={n.values} foot={n.was > 0 && n.was < n.kept ? `De ${n.was} à ${n.kept} %` : `${n.kept} % en mémoire`} />
        {/each}
      </div>
    {/if}
  {:else if ($reviewStats?.total ?? 0) === 0}
    <p>
      Écrivez une carte dans une note : <code>{'{{c1::mot caché}}'}</code> ou <code>Question :: Réponse</code>.
    </p>
  {:else if $reviewStats?.nextDue}
    <p>Prochaine révision {formatUntil($reviewStats.nextDue)}.</p>
  {/if}
  <button class="btn primary" onclick={closeReview}>Retour aux notes</button>
</div>

<style>
  .done {
    display: grid;
    justify-items: center;
    gap: 0.5rem;
    max-width: 44rem;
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
  .shelf {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 1rem;
    margin-top: 1.5rem;
  }
  .shelf > :global(*) {
    width: 10rem;
  }
  code {
    padding: 0.05em 0.4em;
    border-radius: 4px;
    background: var(--code-bg);
    font-family: var(--font-mono);
    font-size: 0.9em;
  }
  .btn {
    margin-top: 1.5rem;
  }
</style>
