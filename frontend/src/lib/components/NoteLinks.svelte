<script lang="ts">
  /**
   * Liens d'une note : les `[[liens]]` qu'elle contient (sortants) et les
   * notes qui pointent vers elle (entrants). Calculés sur le store local,
   * sans requête : un clic ouvre la note visée.
   */
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import { notes, selectNote } from '../stores/workspace';
  import { backlinksFor, outgoingLinks } from '../wiki';
  import type { Note } from '../api/types';
  import { tr } from '../i18n.ts';

  let { note, onclose }: { note: Note; onclose: () => void } = $props();

  const outgoing = $derived(outgoingLinks(note, $notes));
  const incoming = $derived(backlinksFor(note, $notes));

  async function open(id: string): Promise<void> {
    await selectNote(id);
    onclose();
  }
</script>

<Dialog title={tr('Links of this note')} {onclose} width="32rem">
  <p class="hint">
    {tr('Type')} <code>{tr('[[note title]]')}</code> {tr('(or')} <code>{tr('[[title|alias]]')}</code>{tr(') in the text to make a link. Links can be clicked in the preview.')}
  </p>

  <section>
    <h3>{tr('This note leads to')}</h3>
    {#if outgoing.length === 0}
      <p class="hint">{tr('No other note: there is no link')} <code>[[…]]</code> {tr('in the text.')}</p>
    {:else}
      <div class="actions">
        {#each outgoing as o (o.note.id)}
          <button class="action" onclick={() => void open(o.note.id)}>
            <Icon name="notes" size={16} />
            <span>
              <strong>{o.note.title || tr('Untitled')}</strong>
              {#if o.link.label !== o.link.target}<small>{tr('“{label}”', { label: o.link.label })}</small>{/if}
            </span>
          </button>
        {/each}
      </div>
    {/if}
  </section>

  <section>
    <h3>{tr('Notes that lead here')}</h3>
    {#if incoming.length === 0}
      <p class="hint">{tr('No other note links to this one.')}</p>
    {:else}
      <div class="actions">
        {#each incoming as n (n.id)}
          <button class="action" onclick={() => void open(n.id)}>
            <Icon name="notes" size={16} />
            <span><strong>{n.title || tr('Untitled')}</strong></span>
          </button>
        {/each}
      </div>
    {/if}
  </section>
</Dialog>

<style>
  section {
    margin-top: 1.3rem;
  }
</style>
