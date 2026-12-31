<script lang="ts">
  /**
   * Renommer une étiquette dans toutes les notes. Un nom déjà pris fusionne les
   * deux : la boîte le dit avant, car on ne pourra plus les séparer.
   */
  import Dialog from './Dialog.svelte';
  import { allTags, notes, renameTag } from '../stores/workspace';
  import { cleanTag, offerTags, sameTag } from '../tags.ts';
  import { tr, trn } from '../i18n.ts';

  let { tag, onclose }: { tag: string; onclose: () => void } = $props();

  // La boîte s'ouvre sur une étiquette et se ferme : le nom de départ ne change pas.
  // svelte-ignore state_referenced_locally
  let value = $state(tag);
  let busy = $state(false);
  let field = $state<HTMLInputElement | null>(null);

  const uid = $props.id();
  const name = $derived(cleanTag(value));
  const same = $derived(sameTag(name, tag));
  const target = $derived(same ? undefined : $allTags.find((t) => sameTag(t.tag, name)));
  const alike = (query: string) => offerTags($allTags, query, [tag]).offers.filter((o) => !o.fresh);
  /** Avant toute frappe, celles qui commencent comme elle (souvent la même en double), sinon les plus utilisées. */
  const others = $derived.by(() => {
    if (!same) return alike(name);
    const near = alike(tag.slice(0, 3));
    return near.length > 0 ? near : alike('');
  });
  const touched = $derived(
    $notes.filter((n) => (n.tags ?? []).some((t) => sameTag(t, tag) || (target && sameTag(t, target.tag)))).length
  );

  /** Le focus revient au champ : `Entrée` valide. */
  function choose(name: string): void {
    value = name;
    field?.focus();
  }

  async function submit(): Promise<void> {
    if (busy || !name || name === tag) return;
    busy = true;
    if (await renameTag(tag, target?.tag ?? name)) onclose();
    busy = false;
  }
</script>

<Dialog title={tr('Rename the tag')} {onclose} width="27rem">
  <form
    id={uid}
    onsubmit={(e) => {
      e.preventDefault();
      void submit();
    }}
  >
    <input class="input" data-autofocus aria-label={tr('Name of the tag')} aria-describedby="{uid}-effect" autocomplete="off" spellcheck="false" bind:this={field} bind:value onfocus={(e) => e.currentTarget.select()} />
  </form>

  <p class="effect" id="{uid}-effect" aria-live="polite">
    {#if target}
      {trn(touched, 'The two tags become one, “{tag}”, in {n} note. You cannot separate them afterwards.', 'The two tags become one, “{tag}”, in {n} notes. You cannot separate them afterwards.', { tag: target.tag })}
    {:else}
      {trn(touched, 'The change applies to {n} note.', 'The change applies to {n} notes.')}
    {/if}
  </p>

  {#if others.length > 0}
    <h3 class="merge">{tr('Merge with an existing tag')}</h3>
    <ul>
      {#each others as o (o.tag)}
        <li>
          <button class="choice" aria-pressed={target?.tag === o.tag} onclick={() => choose(o.tag)}>
            <span class="tag-text">{o.tag}</span>
            <small>{trn(o.count, '{n} note', '{n} notes')}</small>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#snippet footer()}
    <button class="btn" onclick={onclose}>{tr('Cancel')}</button>
    <button class="btn primary" type="submit" form={uid} disabled={busy || !name || name === tag}>{target ? tr('Merge') : tr('Rename')}</button>
  {/snippet}
</Dialog>

<style>
  .effect {
    margin: 0.6rem 0 0;
    color: var(--text-soft);
    font-size: var(--t-sm);
    line-height: 1.5;
    text-wrap: pretty;
  }
  .merge {
    margin: 1.2rem 0 0.3rem;
    color: var(--text-soft);
    font-size: var(--t-sm);
    font-weight: 600;
  }
  ul {
    margin: 0 -0.7rem;
    padding: 0;
    list-style: none;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    height: 32px;
    padding: 0 0.7rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .choice:hover {
    background: var(--hover);
  }
  .choice[aria-pressed='true'] {
    background: var(--accent-soft);
  }
  .choice .tag-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text);
    text-overflow: ellipsis;
  }
  small {
    color: var(--text-faint);
    font-size: var(--t-xs);
    font-variant-numeric: tabular-nums;
  }
</style>
