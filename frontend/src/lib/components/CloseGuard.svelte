<script lang="ts">
  /**
   * Fermeture de la fenêtre : la dernière saisie est écrite d'abord. Si elle
   * ne peut pas l'être, l'utilisateur choisit — jamais de perte silencieuse.
   */
  import { onMount } from 'svelte';
  import { api } from '../api/client';
  import { flushSave } from '../stores/workspace';
  import ConfirmDialog from './ConfirmDialog.svelte';

  let unsaved = $state(false);

  async function onRequest(): Promise<void> {
    // Second essai : une frappe a pu arriver pendant la première écriture.
    if ((await flushSave()) || (await flushSave())) {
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
    title="Quitter sans enregistrer ?"
    message="Vos dernières modifications n'ont pas pu être enregistrées. Si vous quittez maintenant, elles seront perdues."
    confirmLabel="Quitter quand même"
    onconfirm={() => void api.confirmClose()}
    oncancel={() => (unsaved = false)}
  />
{/if}
