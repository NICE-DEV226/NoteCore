<script lang="ts">
  import Icon from './Icon.svelte';

  /** État d'écran vide compréhensible (cahier des charges §4.3). */
  let {
    icon = 'notes',
    title,
    message,
    actionLabel,
    onaction
  }: {
    /** Nom d'icône (Icon.svelte). */
    icon?: string;
    title: string;
    message: string;
    actionLabel?: string;
    onaction?: () => void;
  } = $props();
</script>

<div class="empty" role="status">
  <div class="empty-icon"><Icon name={icon} size={28} /></div>
  <h3>{title}</h3>
  <p>{message}</p>
  {#if actionLabel && onaction}
    <button class="btn" onclick={onaction}>{actionLabel}</button>
  {/if}
</div>

<style>
  .empty {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 0.35rem;
    text-align: center;
    padding: 2rem;
    height: 100%;
  }

  .empty-icon {
    display: grid;
    place-items: center;
    color: var(--text-faint);
    margin-bottom: 0.25rem;
  }

  h3 {
    margin: 0;
    font-size: 0.9375rem;
    color: var(--text);
  }

  p {
    margin: 0;
    font-size: var(--t-sm);
    color: var(--text-soft);
    max-width: 24rem;
    line-height: 1.5;
  }
  .btn {
    margin-top: 0.9rem;
  }
</style>
