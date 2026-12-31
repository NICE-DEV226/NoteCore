<script lang="ts">
  /**
   * Champ d'ajout d'étiquettes : propose celles qui existent, pour ne pas en
   * créer une deuxième qui veut dire la même chose. Le focus reste dans le champ.
   */
  import { cleanTag, offerTags, sameTag, type TagUse } from '../tags.ts';
  import { tr, trn } from '../i18n.ts';

  let { all, has, onadd }: { all: TagUse[]; has: string[]; onadd: (tag: string) => void } = $props();

  let value = $state('');
  let open = $state(false);
  /** Ligne choisie aux flèches ; `null` tant qu'on n'y a pas touché. */
  let moved = $state<number | null>(null);
  let list = $state<HTMLUListElement | null>(null);

  const uid = $props.id();
  const found = $derived(offerTags(all, value, has));
  const at = $derived(moved ?? found.at);
  const shown = $derived(open && found.offers.length > 0);

  function add(raw: string): void {
    for (const tag of raw.split(',').map(cleanTag)) if (tag && !has.some((t) => sameTag(t, tag))) onadd(tag);
    value = '';
    moved = null;
    open = false;
  }

  function move(step: number): void {
    const n = found.offers.length;
    if (!shown) open = true;
    else moved = at < 0 && step < 0 ? n - 1 : (at + step + n) % n;
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.isComposing) return;
    const picked = shown ? found.offers[at] : undefined;
    if (e.key === 'ArrowDown') move(1);
    else if (e.key === 'ArrowUp') move(-1);
    else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey && picked && value.trim())) add(picked?.tag ?? value);
    else if (e.key === 'Escape' && (shown || value)) {
      e.stopPropagation();
      if (shown) open = false;
      else value = '';
    } else return;
    e.preventDefault();
  }

  /** La liste ne sort pas de la fenêtre quand le champ est tout à droite. */
  function fit(el: HTMLElement): void {
    const over = el.getBoundingClientRect().right - (window.innerWidth - 8);
    if (over > 0) el.style.left = `${-over}px`;
  }

  $effect(() => {
    list?.children[at]?.scrollIntoView({ block: 'nearest' });
  });
</script>

<span class="field">
  <input
    role="combobox"
    aria-expanded={shown}
    aria-controls="{uid}-list"
    aria-autocomplete="list"
    aria-activedescendant={shown && at >= 0 ? `${uid}-${at}` : undefined}
    autocomplete="off"
    spellcheck="false"
    placeholder={tr('Add a tag')}
    aria-label={tr('Add a tag')}
    bind:value
    oninput={() => {
      moved = null;
      open = true;
      // Une virgule termine une étiquette.
      if (value.includes(',')) add(value);
    }}
    onfocus={() => (open = true)}
    onclick={() => (open = true)}
    onblur={() => add(value)}
    {onkeydown}
  />
  {#if shown}
    <!-- Le champ garde le focus : le quitter ajouterait le texte tapé. -->
    <ul id="{uid}-list" role="listbox" aria-label={tr('Tags')} bind:this={list} {@attach fit} onmousedown={(e) => e.preventDefault()}>
      {#each found.offers as offer, i (offer.tag)}
        <!-- svelte-ignore a11y_click_events_have_key_events : les touches passent par le champ -->
        <li id="{uid}-{i}" role="option" aria-selected={i === at} onclick={() => add(offer.tag)}>
          {#if offer.fresh}
            <span class="name">{tr('Create “{tag}”', { tag: offer.tag })}</span>
          {:else}
            <span class="name tag-text">{offer.tag}</span>
            <small>{trn(offer.count, '{n} note', '{n} notes')}</small>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</span>

<style>
  .field {
    position: relative;
  }
  input {
    width: 9rem;
    height: 24px;
    padding: 0 0.4rem;
    margin-left: -0.4rem;
    border: none;
    border-radius: var(--radius-sm);
    outline: none;
    background: transparent;
    color: var(--text);
    font: inherit;
  }
  input::placeholder {
    color: var(--text-faint);
  }
  input:hover,
  input:focus {
    background: var(--input-bg);
  }
  ul {
    position: absolute;
    z-index: 20;
    top: calc(100% + 4px);
    left: -0.4rem;
    width: 16rem;
    margin: 0;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    box-shadow: var(--shadow-md);
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    height: 30px;
    padding: 0 0.6rem;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  li:hover {
    background: var(--hover);
  }
  li[aria-selected='true'] {
    background: var(--accent-soft);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small {
    color: var(--text-faint);
    font-size: var(--t-xs);
    font-variant-numeric: tabular-nums;
  }
</style>
