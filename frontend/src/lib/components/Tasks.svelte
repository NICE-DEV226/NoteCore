<script lang="ts">
  /**
   * Page « Tâches » : les cases à cocher de toutes les notes, réunies. Cocher
   * ici coche dans la note ; le texte ouvre la note à cet endroit.
   */
  import { SvelteSet } from 'svelte/reactivity';
  import { get } from 'svelte/store';
  import EmptyState from './EmptyState.svelte';
  import { noteTasks, openTasks, toggleNoteTask } from '../stores/tasks';
  import { covers, folders, notes, selectNote } from '../stores/workspace';
  import { openAt } from '../stores/ui';
  import { folderPath, pathLabel } from '../utils/folders';
  import type { Task } from '../utils/tasks';
  import { tr, trn } from '../i18n.ts';

  let showDone = $state(false);
  /** Cochées pendant cette visite : elles restent en place, on peut se raviser. */
  const touched = new SvelteSet<string>();
  const key = (noteId: string, task: Task): string => `${noteId}:${task.line}`;

  // L'ordre est celui de l'ouverture : cocher modifie la note, la liste ne doit pas sauter.
  const order = new Map([...get(notes)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((n, i) => [n.id, i]));

  const groups = $derived(
    $noteTasks
      .map(({ note, tasks }) => ({ note, tasks: tasks.filter((t) => showDone || !t.done || touched.has(key(note.id, t))) }))
      .filter((g) => g.tasks.length > 0)
      .sort((a, b) => (order.get(a.note.id) ?? -1) - (order.get(b.note.id) ?? -1))
  );
  const doneCount = $derived($noteTasks.reduce((sum, n) => sum + n.tasks.filter((t) => t.done).length, 0));

  function toggle(noteId: string, task: Task): void {
    touched.add(key(noteId, task));
    toggleNoteTask(noteId, task.line);
  }

  function open(noteId: string, task: Task): void {
    openAt.set({ noteId, at: task.at });
    void selectNote(noteId);
  }

</script>

<div class="tasks">
  <div class="inner">
    <header>
      <div>
        <h1>{tr('Tasks')}</h1>
        <p>
          {#if $openTasks.tasks > 0}{trn($openTasks.notes, '{tasks} open, in {n} note', '{tasks} open, in {n} notes', { tasks: $openTasks.tasks })}{:else}{tr('The checkboxes of your notes, gathered here.')}{/if}
        </p>
      </div>
      {#if doneCount > 0}
        <button class="btn sm" aria-pressed={showDone} onclick={() => (showDone = !showDone)}>
          {showDone ? tr('Hide completed tasks') : doneCount > 1 ? tr('Show the {n} completed', { n: doneCount }) : tr('Show the completed task')}
        </button>
      {/if}
    </header>

    {#each groups as { note, tasks } (note.id)}
      <section aria-label={note.title || tr('Untitled')}>
        <h2>
          <button onclick={() => void selectNote(note.id)}>
            <span class="square" data-cover={note.folderId ? $covers.get(note.folderId) : undefined}></span>
            <span class="title">{note.title || tr('Untitled')}</span>
          </button>
          <span class="place">{note.folderId ? pathLabel(folderPath($folders, note.folderId)) : tr('Unsorted')}</span>
        </h2>
        <ul>
          {#each tasks as task (task.line)}
            <li class:done={task.done} style:padding-left="{task.depth * 1.5}rem">
              <input type="checkbox" checked={task.done} aria-label={task.text} onchange={() => toggle(note.id, task)} />
              <button class="text" title={tr('Open the note at this place')} onclick={() => open(note.id, task)}>{task.text}</button>
            </li>
          {/each}
        </ul>
      </section>
    {:else}
      {#if doneCount > 0}
        <EmptyState icon="check-square" title={tr('All done')} message={tr('There is no open checkbox left in your notes.')} />
      {:else}
        <EmptyState icon="check-square" title={tr('No tasks')} message={tr('Add a checkbox to a note with the toolbar button: it will appear here.')} />
      {/if}
    {/each}
  </div>
</div>

<style>
  .tasks {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .inner {
    max-width: 46rem;
    margin: 0 auto;
    padding: 2rem 2.25rem 3rem;
  }
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.75rem;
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
  section {
    padding: 0.9rem 0 1rem;
    border-top: 1px solid var(--border);
    /* Hors de l'écran, une note ne coûte rien à afficher. */
    content-visibility: auto;
    contain-intrinsic-size: auto 8rem;
  }
  h2 {
    display: flex;
    align-items: baseline;
    gap: 0.7rem;
    margin: 0 0 0.4rem;
    font-size: var(--t-md);
    font-weight: 600;
  }
  h2 button {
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
  h2 button:hover .title {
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
  }
  input {
    flex-shrink: 0;
    width: 1rem;
    height: 1rem;
    margin: 0;
    accent-color: var(--accent);
    transform: translateY(0.12rem);
    cursor: pointer;
  }
  .text {
    flex: 1;
    min-width: 0;
    padding: 0.3rem 0.6rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    line-height: 1.45;
    text-align: left;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .text:hover {
    background: var(--hover);
  }
  .done .text {
    color: var(--text-faint);
    text-decoration: line-through;
    text-decoration-color: color-mix(in oklab, currentColor 45%, transparent);
  }
</style>
