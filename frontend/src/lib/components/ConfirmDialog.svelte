<script lang="ts">
  /**
   * Fenêtre de confirmation avant opération destructive
   * (cahier des charges §4.3 : « Confirmation avant suppression »).
   * Le focus se pose sur l'action la plus sûre : « Annuler ».
   */
  import Dialog from './Dialog.svelte';
  import { tr } from '../i18n.ts';

  let {
    title,
    message,
    confirmLabel = tr('Delete'),
    onconfirm,
    oncancel
  }: {
    title: string;
    message: string;
    confirmLabel?: string;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

  const descId = $props.id();
</script>

<Dialog {title} onclose={oncancel} width="27rem" describedby={descId}>
  <p id={descId}>{message}</p>
  {#snippet footer()}
    <button class="btn" data-autofocus onclick={oncancel}>{tr('Cancel')}</button>
    <button class="btn danger" onclick={onconfirm}>{confirmLabel}</button>
  {/snippet}
</Dialog>

<style>
  p {
    margin: 0;
    color: var(--text-soft);
    line-height: 1.55;
    text-wrap: pretty;
  }
</style>
