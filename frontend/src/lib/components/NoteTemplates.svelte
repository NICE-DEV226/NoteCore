<script lang="ts">
  /**
   * Modèles de notes : des squelettes prêts à l'emploi (compte rendu,
   * séance, TP…) pour ne pas repartir d'une page blanche. Les modèles
   * personnels sont conservés dans les réglages (`noteTemplates`) ;
   * appliquer un modèle crée une note et y insère le contenu — rien
   * n'est appliqué par-dessus une note existante.
   */
  import { onMount } from 'svelte';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import { api } from '../api/client';
  import { createNote, selectedNote, updateNote } from '../stores/workspace';
  import { lang, tr } from '../i18n.ts';

  interface Template {
    id: string;
    name: string;
    content: string;
    builtin?: boolean;
  }

  const BUILTINS: Template[] = [
    {
      id: 'builtin-cours',
      name: tr('Lecture notes'),
      builtin: true,
      content: lang === 'fr'
        ? `# <Sujet du cours>\n\n**Date :** \n**Intervenant :** \n\n## Idées principales\n\n- \n\n## Exemples\n\n\`\`\`\n\n\`\`\`\n\n## À retenir\n\n- \n`
        : `# <Course topic>\n\n**Date:** \n**Lecturer:** \n\n## Main ideas\n\n- \n\n## Examples\n\n\`\`\`\n\n\`\`\`\n\n## To remember\n\n- \n`
    },
    {
      id: 'builtin-compte-rendu',
      name: tr('Meeting notes'),
      builtin: true,
      content: lang === 'fr'
        ? `# Compte rendu — <date>\n\n## Présents\n\n## Ordre du jour\n\n1. \n\n## Décisions\n\n- \n\n## Actions à mener\n\n- [ ] \n\n## Prochaines étapes\n\n`
        : `# Meeting — <date>\n\n## Attendees\n\n## Agenda\n\n1. \n\n## Decisions\n\n- \n\n## Actions\n\n- [ ] \n\n## Next steps\n\n`
    },
    {
      id: 'builtin-tp',
      name: tr('Lab report'),
      builtin: true,
      content: lang === 'fr'
        ? `# TP <numéro> — <sujet>\n\n**Date :** \n**Binôme :** \n\n## Objectif\n\n## Protocole\n\n## Résultats\n\n| Mesure | Valeur |\n| --- | --- |\n|  |  |\n\n## Analyse\n\n## Conclusion\n\n`
        : `# Lab <number> — <topic>\n\n**Date:** \n**Partner:** \n\n## Goal\n\n## Protocol\n\n## Results\n\n| Measure | Value |\n| --- | --- |\n|  |  |\n\n## Analysis\n\n## Conclusion\n\n`
    },
    {
      id: 'builtin-projet',
      name: tr('Project idea'),
      builtin: true,
      content: lang === 'fr'
        ? `# <Nom du projet>\n\n## Problème\n\n## Solution envisagée\n\n## Étapes\n\n- [ ] Cadrage\n- [ ] Prototype\n- [ ] Tests\n\n## Ressources\n\n`
        : `# <Project name>\n\n## Problem\n\n## Proposed solution\n\n## Steps\n\n- [ ] Scope\n- [ ] Prototype\n- [ ] Tests\n\n## Resources\n\n`
    }
  ];

  const SETTINGS_KEY = 'noteTemplates';

  let {
    onclose
  }: { onclose: () => void } = $props();

  let customs = $state<Template[]>([]);
  let busy = $state(false);
  let error = $state('');
  let saving = $state(false);
  let newName = $state('');
  const openNote = $derived($selectedNote);

  const uid = $props.id();

  async function load(): Promise<void> {
    try {
      const settings = await api.getSettings();
      const raw = settings[SETTINGS_KEY];
      if (!raw) return;
      const parsed = JSON.parse(raw) as { id?: string; name?: string; content?: string }[];
      customs = (Array.isArray(parsed) ? parsed : [])
        .filter((t) => t.name && typeof t.content === 'string')
        .map((t, i) => ({ id: t.id || `custom-${i}`, name: String(t.name), content: String(t.content) }));
    } catch {
      customs = [];
    }
  }

  async function persist(): Promise<void> {
    await api.setSetting(SETTINGS_KEY, JSON.stringify(
      customs.map(({ name, content }) => ({ name, content }))
    ));
  }

  async function apply(t: Template): Promise<void> {
    busy = true;
    error = '';
    try {
      const created = await createNote(null);
      if (!created) {
        error = tr('The note could not be created.');
        return;
      }
      updateNote(created.id, { content: t.content });
      onclose();
    } catch (e) {
      error = e instanceof Error ? e.message : tr('The note could not be created.');
    } finally {
      busy = false;
    }
  }

  async function saveCurrent(): Promise<void> {
    const name = newName.trim();
    if (!name || !openNote) return;
    saving = true;
    error = '';
    try {
      customs = [...customs.filter((t) => t.name.toLowerCase() !== name.toLowerCase()),
        { id: `custom-${Date.now()}`, name, content: openNote.content }];
      await persist();
      newName = '';
    } catch (e) {
      error = e instanceof Error ? e.message : tr('The template could not be saved.');
    } finally {
      saving = false;
    }
  }

  async function removeCustom(id: string): Promise<void> {
    customs = customs.filter((t) => t.id !== id);
    try {
      await persist();
    } catch {
      // Le réglage reste cohérent au prochain enregistrement.
    }
  }

  onMount(() => void load());
</script>

<Dialog title={tr('New note from a template')} {onclose} width="32rem">
  <div class="actions">
    {#each BUILTINS as t (t.id)}
      <button class="action" disabled={busy} onclick={() => void apply(t)}>
        <Icon name="notes" size={16} />
        <span><strong>{t.name}</strong></span>
      </button>
    {/each}
    {#each customs as t (t.id)}
      <div class="custom">
        <button class="action" disabled={busy} onclick={() => void apply(t)}>
          <Icon name="star" size={16} />
          <span><strong>{t.name}</strong><small>{tr('Your template')}</small></span>
        </button>
        <button class="icon-btn" aria-label={tr('Delete the template {name}', { name: t.name })} title={tr('Delete this template')} onclick={() => void removeCustom(t.id)}>
          <Icon name="trash" size={15} />
        </button>
      </div>
    {/each}
  </div>

  {#if openNote}
    <form onsubmit={(e) => { e.preventDefault(); void saveCurrent(); }}>
      <h3><label for="{uid}-name">{tr('Keep the open note as a template')}</label></h3>
      <div class="row">
        <input class="input" id="{uid}-name" bind:value={newName} placeholder={tr('Template name')} maxlength="60" />
        <button type="submit" class="btn" disabled={saving || !newName.trim()}>
          {saving ? tr('Saving…') : tr('Save')}
        </button>
      </div>
      <p class="hint">{tr('The current content of “{title}” will be the template.', { title: openNote.title || tr('Untitled') })}</p>
    </form>
  {/if}

  {#if error}<p class="message error" role="alert">{error}</p>{/if}
</Dialog>

<style>
  .custom {
    display: flex;
    align-items: center;
    padding-right: 0.3rem;
  }
  form {
    display: grid;
    gap: 0.5rem;
    margin-top: 1.1rem;
    padding-top: 1.1rem;
    border-top: 1px solid var(--border);
  }
  form h3 {
    margin: 0;
  }
  .row {
    display: flex;
    gap: 0.5rem;
  }
  .message {
    margin-top: 1rem;
  }
</style>
