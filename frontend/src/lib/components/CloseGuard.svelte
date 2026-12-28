<script lang="ts">
  /**
   * Fermeture de la fenêtre : la dernière saisie est écrite d'abord. Si elle
   * ne peut pas l'être, l'utilisateur choisit — jamais de perte silencieuse.
   */
  import { onMount } from 'svelte';
  import { api } from '../api/client';
  import { flushSave } from '../stores/workspace';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import { tr } from '../i18n.ts';

  /** Plus court que closeTimeout (8 s) côté Go, qui ferme sans rien demander. */
  const ANSWER_WITHIN_MS = 6000;

  let unsaved = $state(false);

  async function writeAll(): Promise<boolean> {
    // Second essai : une frappe a pu arriver pendant la première écriture.
    return (await flushSave()) || (await flushSave());
  }

  async function onRequest(): Promise<void> {
    const tooLate = new Promise<false>((resolve) => setTimeout(() => resolve(false), ANSWER_WITHIN_MS));
    if (await Promise.race([writeAll(), tooLate])) {
      await api.confirmClose();
      return;
    }
    await api.cancelClose();
    unsaved = true;
  }

  onMount(() => api.onCloseRequest(() => void onRequest()));
</script>

{#if unsaved}
  <ConfirmDialog
    title={tr('Quit without saving?')}
    message={tr('Your latest changes could not be saved. If you quit now, they will be lost.')}
    confirmLabel={tr('Quit anyway')}
    onconfirm={() => void api.confirmClose()}
    oncancel={() => (unsaved = false)}
  />
{/if}
