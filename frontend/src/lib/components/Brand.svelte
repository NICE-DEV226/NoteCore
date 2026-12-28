<script lang="ts">
  /**
   * Identité : le N à la couleur du texte, son carré à la couleur du
   * surligneur, suivi du nom en toutes lettres. Le nom est du
   * texte, pas une image : net à toutes les tailles et lisible en sombre.
   */
  let { size = 30, stacked = false, markOnly = false }: { size?: number; stacked?: boolean; markOnly?: boolean } = $props();
</script>

<span class="brand" class:stacked style:--size="{size}px">
  <svg class="mark" viewBox="-5 0 110 110" role="img" aria-label="NoteCore">
    <path fill="currentColor" fill-rule="evenodd" d="M0 18 32 0 78 31V2L100 18V92L68 110 22 79V108L0 92ZM32 37V73H68V37Z" />
    <rect class="dot" x="39" y="44" width="22" height="22" />
  </svg>
  {#if !markOnly}<span class="name" aria-hidden="true">Note<span class="core">Core</span></span>{/if}
</span>

<style>
  .brand {
    display: inline-flex;
    align-items: center;
    gap: calc(var(--size) * 0.36);
    color: var(--text);
  }
  .brand.stacked {
    flex-direction: column;
    gap: calc(var(--size) * 0.28);
  }
  .mark {
    flex-shrink: 0;
    width: var(--size);
    height: var(--size);
  }
  .dot {
    fill: var(--signal);
  }
  .name {
    font-family: var(--font-heading);
    font-size: calc(var(--size) * 0.66);
    font-weight: 400;
    letter-spacing: -0.02em;
    line-height: 1;
  }
  .core {
    font-weight: 750;
  }
</style>
