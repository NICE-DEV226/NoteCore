/**
 * Toutes les tâches, note par note. Rien n'est stocké à part : une tâche est
 * une case à cocher dans le texte d'une note, cette liste ne fait que la lire.
 */
import { derived, get } from 'svelte/store';
import { readTasks, toggleTask, type Task } from '../utils/tasks';
import { notes, updateNote } from './workspace';
import type { Note } from '../api/types';

// À chaque frappe, une seule note change : les autres ne sont pas relues.
const known = new WeakMap<Note, Task[]>();
function tasksOf(note: Note): Task[] {
  let tasks = known.get(note);
  if (!tasks) known.set(note, (tasks = readTasks(note.content)));
  return tasks;
}

export const noteTasks = derived(notes, ($notes) => $notes.map((note) => ({ note, tasks: tasksOf(note) })).filter((n) => n.tasks.length > 0));

export const openTasks = derived(noteTasks, ($list) => {
  const left = $list.map((n) => n.tasks.filter((t) => !t.done).length).filter((n) => n > 0);
  return { tasks: left.reduce((a, b) => a + b, 0), notes: left.length };
});

export function toggleNoteTask(noteId: string, line: number): void {
  const note = get(notes).find((n) => n.id === noteId);
  const content = note && toggleTask(note.content, line);
  if (content) updateNote(noteId, { content });
}
