<script lang="ts">
  /**
   * Accueil : reprendre une note, traiter ce qui attend, ouvrir un dossier.
   * La mémoire vient en dernier et seulement si des cartes ont été apprises :
   * c'est un moteur parmi d'autres, pas le centre de l'application.
   */
  import { cubicOut } from 'svelte/easing';
  import { Tween } from 'svelte/motion';
  import Icon from './Icon.svelte';
  import MemoryRows from './MemoryRows.svelte';
  import MemoryTimeline from './MemoryTimeline.svelte';
  import { covers, createNote, folders, folderTree, goTo, inboxCount, inboxSuggestions, notes, openView, selectNote } from '../stores/workspace';
  import { openTasks } from '../stores/tasks';
  import { templateDialog } from '../stores/ui';
  import { mastery, memory, reviewStats, startReview } from '../stores/review';
  import { openGuide } from '../stores/guide';
  import { formatRelative, formatUntil } from '../utils/format';
  import { folderPath, pathLabel, subtreeIds } from '../utils/folders';
  import { DAY, outlook, recall } from '../utils/memory';
  import { duration } from '../utils/motion';
  import type { Note } from '../api/types';
  import { locale, tr, trn } from '../i18n.ts';

  const todayRaw = new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const today = todayRaw.charAt(0).toUpperCase() + todayRaw.slice(1);

  const recent = $derived([...$notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5));
  /** Notes à ranger pour lesquelles un dossier est vraiment proposé. */
  const suggested = $derived($notes.filter((n) => !n.folderId && $inboxSuggestions.get(n.id)?.length).length);
  const pinned = $derived($notes.filter((n) => n.isPinned && !recent.some((r) => r.id === n.id)).slice(0, 5));

  const due = $derived($reviewStats?.due ?? 0);
  const fresh = $derived($reviewStats?.new ?? 0);
  const streak = $derived($reviewStats?.streak ?? 0);
  const hasCards = $derived(($reviewStats?.total ?? 0) > 0);
  const maxActivity = $derived(Math.max(1, ...($reviewStats?.activity ?? [0])));
  /** Étiquettes qu'on oublie le plus ; les dossiers ont leurs lignes dans le bloc Mémoire. */
  const weakTags = $derived(
    $mastery
      .filter((r) => r.kind === 'tag' && r.learned > 0 && r.retention < 0.85)
      .sort((a, b) => a.retention - b.retention)
      .slice(0, 4)
  );

  const dueByFolder = $derived(new Map($mastery.filter((r) => r.kind === 'folder').map((r) => [r.id, r.due])));
  /** Les dossiers racine, sous-dossiers compris : ce qu'il y a dedans, et ce qui y attend. */
  const roots = $derived(
    $folderTree.map((node) => {
      const ids = subtreeIds($folders, node.folder.id);
      const last = $notes.reduce((max, n) => (n.folderId && ids.has(n.folderId) && n.updatedAt > max ? n.updatedAt : max), '');
      return {
        id: node.folder.id,
        name: node.folder.name,
        total: node.total,
        last,
        due: [...ids].reduce((sum, id) => sum + (dueByFolder.get(id) ?? 0), 0),
        cards: $memory?.cards.filter((c) => ids.has(c.folderId)) ?? []
      };
    })
  );

  /** Curseur du temps : la date visée, et celle que montrent les carrés en chemin. */
  let ahead = $state(0);
  const shown = Tween.of(() => ahead, { duration: duration(220), easing: cubicOut });
  /** Relue à chaque arrivée de données : l'accueil peut rester ouvert longtemps. */
  const now = $derived.by(() => {
    void $memory;
    return Date.now();
  });

  const learnedAny = $derived($memory?.cards.some((c) => c.seen) ?? false);
  const memoryRows = $derived.by(() => {
    const map = $memory;
    if (!map) return [];
    return roots
      .filter((r) => r.cards.length > 0)
      .map((r) => {
        const target = outlook(r.cards.map((c) => recall(map, c, now + ahead * DAY)));
        return {
          id: r.id,
          name: r.name,
          cover: $covers.get(r.id),
          values: r.cards.map((c) => recall(map, c, now + shown.current * DAY)),
          text: target.learned ? tr('{n}% remembered', { n: Math.round(target.average * 100) }) : tr('To learn')
        };
      });
  });

</script>

{#snippet row(n: Note)}
  <button class="note" onclick={() => void selectNote(n.id)}>
    <span class="square" data-cover={n.folderId ? $covers.get(n.folderId) : undefined}></span>
    <span class="title">{n.title || tr('Untitled')}</span>
    <span class="meta">{n.folderId ? pathLabel(folderPath($folders, n.folderId)) : tr('Unsorted')}</span>
    <span class="when">{formatRelative(n.updatedAt)}</span>
  </button>
{/snippet}

<div class="home">
  <div class="inner">
    {#if $notes.length === 0 && $folders.length === 0}
      <div class="welcome">
        <h1>{tr('Welcome to NoteCore')}</h1>
        <p>{tr('Write a first note, you can file it later. Or set up your folders first, from a template.')}</p>
        <div class="actions">
          <button class="btn primary" onclick={() => void createNote()}>{tr('Write a note')}</button>
          <button class="btn" onclick={() => templateDialog.set({ parentId: null })}>{tr('Create a folder')}</button>
          <button class="btn ghost" onclick={openGuide}>{tr('Read the guide')}</button>
        </div>
      </div>
    {:else}
      <h1>{today}</h1>

      <div class="top">
        <section aria-labelledby="home-recent">
          <h2 id="home-recent">{tr('Continue')}</h2>
          {#if recent.length === 0}
            <p>{tr('No notes yet. Ctrl+N opens one.')}</p>
          {/if}
          {#each recent as n (n.id)}{@render row(n)}{/each}
          {#if pinned.length > 0}
            <h3>{tr('Favorites')}</h3>
            {#each pinned as n (n.id)}{@render row(n)}{/each}
          {/if}
        </section>

        {#if hasCards || $openTasks.tasks > 0 || $inboxCount > 0}
          <section aria-labelledby="home-todo">
            <h2 id="home-todo">{tr('Waiting for you')}</h2>
            {#if hasCards}
              <div class="task">
                <div>
                  {#if due + fresh > 0}
                    <strong>{trn(due + fresh, '{n} card to review', '{n} cards to review')}</strong>
                    <span>{tr('{due} due', { due })}, {trn(fresh, '{n} new', '{n} new cards')}</span>
                  {:else}
                    <strong>{tr('Reviews up to date')}</strong>
                    {#if $reviewStats?.nextDue}<span>{tr('Next card {when}', { when: formatUntil($reviewStats.nextDue) })}</span>{/if}
                  {/if}
                </div>
                {#if due + fresh > 0}<button class="btn primary sm" onclick={() => void startReview()}>{tr('Review')}</button>{/if}
              </div>
            {/if}
            {#if $openTasks.tasks > 0}
              <div class="task">
                <div>
                  <strong>{trn($openTasks.tasks, '{n} open task', '{n} open tasks')}</strong>
                  <span>{trn($openTasks.notes, 'In {n} note', 'In {n} notes')}</span>
                </div>
                <button class="btn sm" onclick={() => void goTo('tasks')}>{tr('View')}</button>
              </div>
            {/if}
            {#if $inboxCount > 0}
              <div class="task">
                <div>
                  <strong>{trn($inboxCount, '{n} note to sort', '{n} notes to sort')}</strong>
                  {#if suggested > 0}<span>{tr('{n} with a suggested folder', { n: suggested })}</span>{/if}
                </div>
                <button class="btn sm" onclick={() => openView({ kind: 'inbox' })}>{tr('Sort')}</button>
              </div>
            {/if}
          </section>
        {/if}
      </div>

      <section aria-labelledby="home-folders">
        <div class="head">
          <h2 id="home-folders">{tr('Folders')}</h2>
          <button class="btn ghost sm" onclick={() => templateDialog.set({ parentId: null })}><Icon name="plus" size={14} /> {tr('New folder')}</button>
        </div>
        {#if roots.length > 0}
          <table>
            <thead>
              <tr>
                <th scope="col">{tr('Name')}</th>
                <th scope="col" class="num">{tr('Notes')}</th>
                {#if hasCards}<th scope="col" class="num">{tr('Due')}</th>{/if}
                <th scope="col" class="date">{tr('Last change')}</th>
              </tr>
            </thead>
            <tbody>
              {#each roots as r (r.id)}
                <tr>
                  <th scope="row">
                    <button onclick={() => openView({ kind: 'folder', folderId: r.id })}>
                      <i class="square" data-cover={$covers.get(r.id)}></i><span>{r.name}</span>
                    </button>
                  </th>
                  <td class="num">{r.total}</td>
                  {#if hasCards}<td class="num">{r.due > 0 ? r.due : ''}</td>{/if}
                  <td class="date">{r.last ? formatRelative(r.last) : ''}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <p>{tr('No folders yet.')}</p>
        {/if}
      </section>

      {#if $memory && learnedAny}
        <section aria-labelledby="home-memory">
          <div class="head">
            <h2 id="home-memory">{tr('Memory')}</h2>
            <div class="activity">
              <span>{streak > 1 ? tr('{n} days in a row', { n: streak }) : tr('Last 14 days')}</span>
              <div class="bars" role="img" aria-label={tr('Cards reviewed over the last 14 days')}>
                {#each $reviewStats?.activity ?? [] as n, i (i)}
                  <span class:today={i === 13} style:height="{Math.max(8, (n / maxActivity) * 100)}%" title={trn(n, '{n} card', '{n} cards')}></span>
                {/each}
              </div>
            </div>
          </div>
          <MemoryTimeline map={$memory} {now} bind:days={ahead} />
          <div class="rows"><MemoryRows rows={memoryRows} /></div>
          {#if weakTags.length > 0}
            <p class="weak">
              {tr('Tags to strengthen:')}
              {#each weakTags as t (t.id)}<span><span class="tag-text">{t.label}</span> {tr('{n}%', { n: Math.round(t.retention * 100) })}</span>{/each}
            </p>
          {/if}
        </section>
      {/if}
    {/if}
  </div>
</div>

<style>
  .home {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    container-type: inline-size;
  }
  .inner {
    max-width: 62rem;
    margin: 0 auto;
    padding: 2rem 2.25rem 3rem;
  }
  h1 {
    margin: 0 0 1.75rem;
    font-family: var(--font-heading);
    font-size: var(--t-xl);
    font-weight: 700;
    letter-spacing: -0.015em;
    line-height: 1.2;
  }
  h2 {
    margin: 0 0 0.5rem;
    font-size: var(--t-md);
    font-weight: 650;
  }
  h3 {
    margin: 1.1rem 0 0.3rem;
    color: var(--text-soft);
    font-size: var(--t-sm);
    font-weight: 600;
  }
  p {
    margin: 0;
    color: var(--text-soft);
    line-height: 1.5;
  }
  .inner > section {
    margin-top: 2.25rem;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.5rem;
  }
  .head h2 {
    margin: 0;
  }

  .welcome {
    max-width: 34rem;
    padding-top: 14vh;
  }
  .welcome h1 {
    margin-bottom: 0.8rem;
    font-size: 2rem;
  }
  .welcome p {
    font-size: 1rem;
    line-height: 1.6;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 1.5rem;
  }

  .top {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 19rem;
    align-items: start;
    gap: 3rem;
  }
  .top > :only-child {
    grid-column: 1 / -1;
  }

  .note {
    display: flex;
    align-items: baseline;
    gap: 0.7rem;
    width: calc(100% + 1.2rem);
    margin: 0 -0.6rem;
    padding: 0.42rem 0.6rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .note:hover {
    background: var(--hover);
  }
  .title,
  .meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    font-weight: 600;
  }
  .meta,
  .when {
    color: var(--text-faint);
    font-size: var(--t-sm);
  }
  .meta {
    flex: 1;
    min-width: 3rem;
  }
  .when {
    white-space: nowrap;
  }

  .task {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.65rem 0;
    border-top: 1px solid var(--border);
  }
  .task div {
    display: grid;
    gap: 0.1rem;
  }
  .task strong {
    font-weight: 600;
  }
  .task span {
    color: var(--text-soft);
    font-size: var(--t-sm);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--t-md);
  }
  th,
  td {
    padding: 0.5rem 0.6rem;
    border-top: 1px solid var(--border);
    font-weight: 400;
    text-align: left;
  }
  thead th {
    padding-block: 0.35rem;
    border-top: none;
    color: var(--text-soft);
    font-size: var(--t-sm);
  }
  th:first-child {
    padding-left: 0;
  }
  th:last-child,
  td:last-child {
    padding-right: 0;
  }
  .num,
  .date {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .num {
    width: 6rem;
  }
  .date {
    width: 12rem;
    color: var(--text-soft);
  }
  /* Toute la ligne ouvre le dossier ; un seul bouton pour le clavier. */
  tbody tr {
    position: relative;
  }
  tbody tr:hover {
    background: var(--hover);
  }
  tbody button {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  tbody button::after {
    content: '';
    position: absolute;
    inset: 0;
  }
  tbody button:focus-visible {
    outline: none;
  }
  tbody button:focus-visible::after {
    outline: 2px solid var(--accent-text);
    outline-offset: -2px;
  }

  .activity {
    display: flex;
    align-items: flex-end;
    gap: 0.7rem;
    color: var(--text-soft);
    font-size: var(--t-sm);
  }
  .bars {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    width: 7rem;
    height: 1.3rem;
  }
  .bars span {
    flex: 1;
    border-radius: 1px;
    background: color-mix(in oklab, var(--text-faint) 55%, transparent);
  }
  .bars .today {
    background: var(--accent);
  }
  .rows {
    margin-top: 0.75rem;
  }
  .weak {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 1rem;
    padding-top: 0.7rem;
    border-top: 1px solid var(--border);
    font-size: var(--t-sm);
  }

  @container (max-width: 46rem) {
    .inner {
      padding: 1.5rem 1.25rem 2rem;
    }
    .top {
      grid-template-columns: minmax(0, 1fr);
      gap: 1.75rem;
    }
  }
</style>
