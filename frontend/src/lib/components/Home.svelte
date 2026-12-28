<script lang="ts">
  /**
   * Accueil : reprendre une note, faire ses révisions, ouvrir un cahier.
   * Trois questions qu'on se pose en arrivant, dans cet ordre ; toutes les
   * valeurs viennent des données réelles.
   */
  import { cubicOut } from 'svelte/easing';
  import { Tween } from 'svelte/motion';
  import Icon from './Icon.svelte';
  import MemoryTimeline from './MemoryTimeline.svelte';
  import Notebook from './Notebook.svelte';
  import { covers, createNote, folders, folderTree, inboxCount, notes, openView, selectNote } from '../stores/workspace';
  import { templateDialog } from '../stores/ui';
  import { mastery, memory, reviewStats, startReview } from '../stores/review';
  import { openGuide } from '../stores/guide';
  import { excerpt, formatRelative, formatUntil } from '../utils/format';
  import { folderPath, pathLabel, subtreeIds } from '../utils/folders';
  import { DAY, outlook, recall } from '../utils/memory';
  import { duration, morph } from '../utils/motion';
  import type { Note } from '../api/types';

  const todayRaw = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const today = todayRaw.charAt(0).toUpperCase() + todayRaw.slice(1);

  const recent = $derived([...$notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5));
  const pinned = $derived($notes.filter((n) => n.isPinned && !recent.some((r) => r.id === n.id)).slice(0, 5));

  const due = $derived($reviewStats?.due ?? 0);
  const fresh = $derived($reviewStats?.new ?? 0);
  const streak = $derived($reviewStats?.streak ?? 0);
  const hasCards = $derived(($reviewStats?.total ?? 0) > 0);
  const maxActivity = $derived(Math.max(1, ...($reviewStats?.activity ?? [0])));
  /** Les matières et étiquettes qu'on oublie le plus : seules elles demandent une action. */
  const weak = $derived(
    $mastery.filter((r) => r.learned > 0 && r.retention < 0.85).sort((a, b) => a.retention - b.retention).slice(0, 4)
  );

  /** Cartes à revoir par matière, sous-dossiers compris. */
  const dueByFolder = $derived(new Map($mastery.filter((r) => r.kind === 'folder').map((r) => [r.id, r.due])));
  const dueIn = (id: string): number => [...subtreeIds($folders, id)].reduce((sum, f) => sum + (dueByFolder.get(f) ?? 0), 0);

  /** Curseur du temps : la date visée, et celle que montrent les carrés en chemin. */
  let ahead = $state(0);
  const shown = Tween.of(() => ahead, { duration: duration(220), easing: cubicOut });
  /** Relue à chaque arrivée de données : l'accueil peut rester ouvert longtemps. */
  const now = $derived.by(() => {
    void $memory;
    return Date.now();
  });

  /** Cartes de chaque matière, sous-dossiers compris, dans un ordre stable. */
  const cardsByRoot = $derived(
    new Map(
      $folderTree.map((node) => {
        const ids = subtreeIds($folders, node.folder.id);
        return [node.folder.id, $memory?.cards.filter((c) => ids.has(c.folderId)) ?? []];
      })
    )
  );
  const learnedAny = $derived($memory?.cards.some((c) => c.seen) ?? false);

  function footer(id: string): string {
    if (ahead > 0 && $memory) {
      const o = outlook((cardsByRoot.get(id) ?? []).map((c) => recall($memory, c, now + ahead * DAY)));
      return o.learned ? `${Math.round(o.average * 100)} % en mémoire` : '';
    }
    const n = dueIn(id);
    return n > 0 ? `${n} à revoir` : '';
  }

  const s = (n: number): string => (n > 1 ? 's' : '');
</script>

{#snippet row(n: Note, lead: boolean)}
  <button class="note" class:lead onclick={() => void selectNote(n.id)}>
    <span class="square" data-cover={n.folderId ? $covers.get(n.folderId) : undefined}></span>
    <span class="body">
      <span class="title">{n.title || 'Sans titre'}</span>
      {#if lead}<span class="excerpt">{excerpt(n.content, 220) || 'Note vide'}</span>{/if}
      <span class="meta">{n.folderId ? pathLabel(folderPath($folders, n.folderId)) : 'À classer'}</span>
    </span>
    <span class="when">{formatRelative(n.updatedAt)}</span>
  </button>
{/snippet}

<div class="home">
  <div class="inner">
    {#if $notes.length === 0 && $folders.length === 0}
      <div class="welcome">
        <h1>Commencez par une matière</h1>
        <p>
          Chaque matière est un cahier avec sa couleur : NoteCore y prépare vos dossiers Cours, TD et TP. Vous pouvez
          aussi écrire tout de suite et ranger plus tard.
        </p>
        <div class="actions">
          <button class="btn primary" onclick={() => templateDialog.set({ parentId: null })}>Créer une matière</button>
          <button class="btn" onclick={() => void createNote()}>Écrire une note</button>
          <button class="btn ghost" onclick={openGuide}>Lire le guide</button>
        </div>
      </div>
    {:else}
      <h1>{today}</h1>

      <section class="covers" aria-labelledby="home-covers">
        <h2 id="home-covers">Mes matières</h2>
        {#if $memory && learnedAny}
          <MemoryTimeline map={$memory} {now} bind:days={ahead} />
        {/if}
        <div class="shelf">
          {#each $folderTree as node (node.folder.id)}
            <Notebook
              name={node.folder.name}
              cover={$covers.get(node.folder.id)}
              meta={`${node.total} note${s(node.total)}`}
              foot={footer(node.folder.id)}
              values={$memory
                ? (cardsByRoot.get(node.folder.id) ?? []).map((c) => recall($memory, c, now + shown.current * DAY))
                : []}
              onclick={(e) => morph(e, () => openView({ kind: 'folder', folderId: node.folder.id }))}
            />
          {/each}
          {#if $inboxCount > 0}
            <button class="loose" onclick={() => openView({ kind: 'inbox' })}>
              <strong>À classer</strong>
              <span>{$inboxCount} note{s($inboxCount)}</span>
              <span class="todo">Voir les propositions</span>
            </button>
          {/if}
          <button class="add" onclick={() => templateDialog.set({ parentId: null })}>
            <Icon name="plus" size={18} />
            Nouvelle matière
          </button>
        </div>
      </section>

      <div class="top">
        <section aria-labelledby="home-recent">
          <h2 id="home-recent">Reprendre</h2>
          {#if recent.length === 0}
            <p class="quiet">Aucune note pour l'instant. Ctrl+N en ouvre une.</p>
          {/if}
          {#each recent as n, i (n.id)}{@render row(n, i === 0)}{/each}
          {#if pinned.length > 0}
            <h3>Favoris</h3>
            {#each pinned as n (n.id)}{@render row(n, false)}{/each}
          {/if}
        </section>

        <aside aria-labelledby="home-review">
          {#if hasCards}
            <h2 id="home-review">
              {#if due + fresh > 0}{due + fresh} carte{s(due + fresh)} à voir{:else}Révisions à jour{/if}
            </h2>
            {#if due + fresh > 0}
              <p>{due} à réviser, {fresh} nouvelle{s(fresh)}</p>
              <button class="btn primary" onclick={() => void startReview()}>Commencer</button>
            {:else if $reviewStats?.nextDue}
              <p>Prochaine carte {formatUntil($reviewStats.nextDue)}.</p>
            {/if}
            <div class="activity">
              <div class="bars" role="img" aria-label="Cartes revues sur les 14 derniers jours">
                {#each $reviewStats?.activity ?? [] as n, i (i)}
                  <span class:today={i === 13} style:height="{Math.max(5, (n / maxActivity) * 100)}%" title={`${n} carte${s(n)}`}></span>
                {/each}
              </div>
              <span>{streak > 0 ? `${streak} jour${s(streak)} d'affilée` : '14 derniers jours'}</span>
            </div>
            {#if weak.length > 0}
              <h3>À renforcer</h3>
              <ul>
                {#each weak as r (r.kind + r.id)}
                  <li>
                    {#if r.kind === 'folder'}<span class="square" data-cover={$covers.get(r.id)}></span>{/if}
                    <span class="weak-name" class:tag-text={r.kind !== 'folder'}>{r.label}</span>
                    <span class="weak-value">{Math.round(r.retention * 100)} % retenu</span>
                  </li>
                {/each}
              </ul>
            {/if}
          {:else}
            <h2 id="home-review">Réviser ses notes</h2>
            <p>
              Dans une note, écrivez <code>Question :: Réponse</code> ou cachez un mot avec <code>{'{{c1::mot}}'}</code>.
              NoteCore en fait des cartes et choisit quand vous les remontrer.
            </p>
          {/if}
        </aside>
      </div>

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
    padding: 2.5rem 2.25rem 3rem;
  }
  h1 {
    margin: 0 0 2rem;
    font-family: var(--font-heading);
    font-size: 2rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.15;
  }
  h2 {
    margin: 0 0 0.6rem;
    font-family: var(--font-heading);
    font-size: var(--t-lg);
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  h3 {
    margin: 1.4rem 0 0.4rem;
    color: var(--text-soft);
    font-size: var(--t-sm);
    font-weight: 600;
  }
  p {
    margin: 0;
    color: var(--text-soft);
    line-height: 1.5;
  }
  .quiet {
    color: var(--text-faint);
  }

  .welcome {
    max-width: 34rem;
    padding-top: 12vh;
  }
  .welcome h1 {
    margin-bottom: 0.8rem;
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
    grid-template-columns: minmax(0, 1fr) 17rem;
    align-items: start;
    gap: 2.5rem;
    margin-bottom: 2.75rem;
  }

  /* --- notes à reprendre -------------------------------------------------- */
  .note {
    display: flex;
    align-items: baseline;
    gap: 0.7rem;
    width: calc(100% + 1.4rem);
    margin: 0 -0.7rem;
    padding: 0.5rem 0.7rem;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .note:hover {
    background: var(--hover);
  }
  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 0.7rem;
  }
  .title {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.9375rem;
    font-weight: 600;
  }
  .meta,
  .when {
    color: var(--text-faint);
    font-size: var(--t-sm);
    white-space: nowrap;
  }
  .meta {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lead {
    padding: 0.7rem;
    margin-bottom: 0.3rem;
  }
  .lead .body {
    display: grid;
    gap: 0.3rem;
  }
  .lead .title {
    font-size: 1.1875rem;
    font-weight: 650;
    letter-spacing: -0.01em;
  }
  .excerpt {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    max-width: 62ch;
    color: var(--text-soft);
    line-height: 1.5;
  }

  /* --- révision ------------------------------------------------------------ */
  aside {
    padding: 1.1rem 1.2rem 1.2rem;
    border-radius: var(--radius-lg);
    background: var(--panel);
  }
  aside h2 {
    margin-bottom: 0.15rem;
    font-size: 1.25rem;
  }
  aside .btn {
    width: 100%;
    margin-top: 0.9rem;
  }
  aside code {
    padding: 0.05em 0.3em;
    border-radius: 4px;
    background: var(--code-bg);
    font-family: var(--font-mono);
    font-size: 0.85em;
  }
  .activity {
    display: grid;
    gap: 0.4rem;
    margin-top: 1.2rem;
    color: var(--text-faint);
    font-size: var(--t-sm);
  }
  .bars {
    display: flex;
    align-items: flex-end;
    gap: 3px;
    height: 2.25rem;
  }
  .bars span {
    flex: 1;
    border-radius: 2px;
    background: color-mix(in oklab, var(--text-faint) 45%, transparent);
  }
  .bars .today {
    background: var(--accent);
  }
  ul {
    display: grid;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--t-sm);
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .weak-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
  }
  .weak-value {
    color: var(--text-faint);
    font-variant-numeric: tabular-nums;
  }

  /* --- les cahiers --------------------------------------------------------- */
  .covers {
    margin-bottom: 2.75rem;
  }
  .shelf {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(9.75rem, 1fr));
    gap: 1rem;
    margin-top: 1rem;
  }
  .loose,
  .add {
    display: flex;
    flex-direction: column;
    border-radius: 6px;
    font: inherit;
    cursor: pointer;
  }
  .loose {
    align-items: flex-start;
    gap: 0.1rem;
    padding: 1.35rem 1.1rem 0.7rem;
    border: none;
    background: var(--chip-bg);
    color: var(--text-soft);
    text-align: left;
  }
  .loose:hover {
    background: var(--hover);
  }
  .loose strong {
    color: var(--text);
    font-family: var(--font-heading);
    font-size: 0.9375rem;
  }
  .loose span {
    font-size: var(--t-sm);
  }
  .loose .todo {
    margin-top: auto;
    font-weight: 600;
  }
  .add {
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 0.8rem;
    border: 1.5px dashed var(--border);
    background: transparent;
    color: var(--text-soft);
    text-align: center;
  }
  .add:hover {
    border-color: var(--text-faint);
    color: var(--text);
  }

  @container (max-width: 46rem) {
    .inner {
      padding: 1.75rem 1.25rem 2rem;
    }
    .top {
      grid-template-columns: minmax(0, 1fr);
      gap: 1.5rem;
    }
    aside {
      order: -1;
    }
  }
</style>
