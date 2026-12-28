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

  let { note, onclose }: { note: Note; onclose: () => void } = $props();

  const outgoing = $derived(outgoingLinks(note, $notes));
  const incoming = $derived(backlinksFor(note, $notes));

  async function open(id: string): Promise<void> {
    await selectNote(id);
    onclose();
  }
</script>

<Dialog title="Liens de la note" {onclose} width="32rem">
  <p class="hint">
    Écrivez <code>[[titre de la note]]</code> (ou <code>[[titre|alias]]</code>) dans le texte pour créer un lien.
    Les liens cliquables apparaissent dans l'aperçu.
  </p>

  <section>
    <h3>Cette note mène à</h3>
    {#if outgoing.length === 0}
      <p class="hint">Aucune autre note : aucun lien <code>[[…]]</code> dans le texte.</p>
    {:else}
      <div class="actions">
        {#each outgoing as o (o.note.id)}
          <button class="action" onclick={() => void open(o.note.id)}>
            <Icon name="notes" size={16} />
            <span>
              <strong>{o.note.title || 'Sans titre'}</strong>
              {#if o.link.label !== o.link.target}<small>« {o.link.label} »</small>{/if}
            </span>
          </button>
        {/each}
      </div>
    {/if}
  </section>

  <section>
    <h3>Notes qui mènent ici</h3>
    {#if incoming.length === 0}
      <p class="hint">Aucune autre note ne pointe vers celle-ci.</p>
    {:else}
      <div class="actions">
        {#each incoming as n (n.id)}
          <button class="action" onclick={() => void open(n.id)}>
            <Icon name="notes" size={16} />
            <span><strong>{n.title || 'Sans titre'}</strong></span>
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
