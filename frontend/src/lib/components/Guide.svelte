<script lang="ts">
  /**
   * Guide de prise en main : cinq écrans courts, au clavier (flèches, Échap).
   * Il explique l'essentiel, montre où vivent les données et propose de créer
   * une note d'exemple qui contient déjà des cartes de révision.
   */
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import MemorySquares from './MemorySquares.svelte';
  import Brand from './Brand.svelte';
  import { api } from '../api/client';
  import type { AppInfo } from '../api/types';
  import { closeGuide } from '../stores/guide';
  import { createNote, updateNote } from '../stores/workspace';
  import { FONTS } from '../fonts';
  import { modal } from '../utils/modal';

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = isMac ? '⌘' : 'Ctrl';

  const STEPS = [
    { id: 'welcome', label: 'Bienvenue' },
    { id: 'write', label: 'Écrire' },
    { id: 'find', label: 'Organiser' },
    { id: 'review', label: 'Réviser' },
    { id: 'data', label: 'Vos données' }
  ] as const;

  let step = $state(0);
  let info = $state<AppInfo | null>(null);
  let copied = $state(false);

  const last = $derived(step === STEPS.length - 1);

  const SAMPLE_TITLE = 'Bienvenue dans NoteCore';
  const SAMPLE = `# Bienvenue dans NoteCore

Ceci est une note d'exemple : modifiez-la ou supprimez-la, elle est à vous.

## Écrire

Le texte est du **Markdown** : *italique*, ==surlignage==, \`code\`, listes, citations, tableaux…

- Le titre se tape en haut, l'enregistrement est automatique.
- Le mode « Scinder », en haut à droite, montre le rendu en direct.

## Réviser

Cachez un mot pour vous tester : le {{c1::noyau}} gère les {{c2::processus}} et la mémoire.

Quelle touche retourne une carte ? :: Espace

Cliquez sur « Réviser », à gauche, pour essayer ces trois cartes.
`;

  /** Chemin à montrer : les dossiers de données de chaque système, en clair. */
  const where = $derived.by(() => {
    if (info?.dataDir) return info.dataDir;
    return info?.os === 'windows' ? '%APPDATA%\\NoteCore' : '~/.config/NoteCore';
  });

  function next(): void {
    if (last) finish();
    else step += 1;
  }
  function prev(): void {
    if (step > 0) step -= 1;
  }
  function finish(): void {
    closeGuide();
  }

  async function createSample(): Promise<void> {
    closeGuide();
    const created = await createNote(null);
    if (created) updateNote(created.id, { title: SAMPLE_TITLE, content: SAMPLE, tags: ['guide'] });
  }

  async function copyPath(): Promise<void> {
    try {
      await navigator.clipboard.writeText(where);
      copied = true;
      setTimeout(() => (copied = false), 1800);
    } catch {
      /* presse-papiers indisponible : le chemin reste affiché et sélectionnable */
    }
  }

  onMount(() => {
    void api.appInfo().then((i) => (info = i)).catch(() => undefined);
  });

  const behave = modal(finish, (e) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (!last) step += 1;
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      prev();
    }
  });
</script>

<div class="overlay" role="presentation">
  <div class="dialog guide" role="dialog" aria-modal="true" aria-labelledby="guide-title" tabindex="-1" {@attach behave}>
    <button class="btn ghost sm skip" onclick={finish} title="Fermer le guide (Échap)">Passer</button>

    <div class="stage">
      {#key step}
        <div class="slide">
          {#if step === 0}
            <Brand size={44} />
            <h2 id="guide-title">Un carnet qui reste chez vous.</h2>
            <p class="lead">
              NoteCore range vos cours et vos idées en Markdown, sans compte ni serveur. Tout fonctionne
              hors ligne, et il vous aide à retenir ce que vous écrivez.
            </p>
            <ul class="points">
              <li><Icon name="database" size={16} /><span><strong>Local.</strong> Vos notes sont sur cet ordinateur, nulle part ailleurs.</span></li>
              <li><Icon name="layers" size={16} /><span><strong>Utile pour apprendre.</strong> Transformez une phrase en carte de révision.</span></li>
              <li><Icon name="archive" size={16} /><span><strong>Sûr.</strong> Sauvegardes vérifiées, exports en Markdown lisible partout.</span></li>
            </ul>
          {:else if step === 1}
            <h2 id="guide-title">Écrivez, l'enregistrement se fait seul.</h2>
            <p class="lead">
              Tapez en Markdown ou servez-vous de la barre au-dessus du texte. En haut à droite, choisissez
              comment voir la note : texte, aperçu, les deux côte à côte, plan ou carte mentale.
            </p>
            <ul class="points">
              <li><Icon name="type" size={16} /><span>Titres <code>#</code>, <strong>gras</strong> <code>**</code>, <em>italique</em> <code>*</code>, listes, citations, tableaux, code.</span></li>
              <li><Icon name="paperclip" size={16} /><span>Le menu <strong>Insérer</strong> ajoute une image, un fichier, un tableau, un bloc de code.</span></li>
              <li><Icon name="undo" size={16} /><span><kbd>{mod}</kbd> <kbd>Z</kbd> annule, <kbd>{mod}</kbd> <kbd>B</kbd> met en gras, <kbd>{mod}</kbd> <kbd>\</kbd> ne garde que le texte à l'écran.</span></li>
            </ul>
          {:else if step === 2}
            <h2 id="guide-title">Un cahier par matière, chacun sa couleur.</h2>
            <p class="lead">
              La couleur suit la matière partout : à l'accueil, dans la liste, dans la recherche. Pour la changer,
              ouvrez le menu <strong>⋯</strong> de la matière.
            </p>
            <div class="shelf" aria-hidden="true">
              {#each [['bleu', 'Réseaux'], ['vert', 'Algorithmique'], ['rouge', 'Projet'], ['jaune', 'Anglais']] as [cover, name] (cover)}
                <span data-cover={cover}><b>{name}</b></span>
              {/each}
            </div>
            <ul class="points">
              <li><Icon name="folder-plus" size={16} /><span><strong>Nouvelle matière</strong> crée le cahier et, si vous voulez, ses dossiers Cours, TD, TP.</span></li>
              <li><Icon name="inbox" size={16} /><span>Une note sans dossier attend dans <strong>À classer</strong>, avec un dossier proposé.</span></li>
              <li><Icon name="search" size={16} /><span><kbd>{mod}</kbd> <kbd>K</kbd> retrouve une note par son titre ou son contenu, et lance toutes les actions.</span></li>
              <li><Icon name="sliders" size={16} /><span>{FONTS.length} polices, thème clair ou sombre, taille du texte : dans les paramètres.</span></li>
            </ul>
          {:else if step === 3}
            <h2 id="guide-title">Écrivez une carte, NoteCore planifie la révision.</h2>
            <p class="lead">
              Il n'y a rien à recopier : les cartes vivent dans la note. Cachez un mot, ou posez une question.
            </p>
            <div class="example">
              <div>
                <strong>Vous écrivez</strong>
                <p>Le <code>{'{{c1::noyau}}'}</code> gère les processus.</p>
                <p><code>Quelle touche retourne une carte ? :: Espace</code></p>
              </div>
              <div>
                <strong>Vous révisez</strong>
                <p>Le <span class="blank"></span> gère les processus.</p>
                <p>Quelle touche retourne une carte ?</p>
              </div>
            </div>
            <ul class="points">
              <li><Icon name="play" size={16} /><span>« Réviser », à gauche, lance la séance. <kbd>Espace</kbd> retourne, <kbd>1</kbd>–<kbd>4</kbd> répondent.</span></li>
              <li class="legend">
                <span class="demo"><MemorySquares values={[1, 0.85, 0.7, 0.55, null]} /></span>
                <span>Chaque carte est un carré sur son cahier : <strong>plein</strong>, vous la savez ; il <strong>rapetisse</strong> avec l'oubli ; <strong>vide</strong>, elle reste à apprendre. Sur l'accueil, avancez le curseur jusqu'à votre examen.</span>
              </li>
              <li><Icon name="rotate" size={16} /><span>L'algorithme FSRS espace les révisions selon vos réponses, en local.</span></li>
            </ul>
          {:else}
            <h2 id="guide-title">Tout est dans un seul dossier.</h2>
            <p class="lead">Voici où NoteCore range votre base. Mettre à jour ou désinstaller l'application ne la touche jamais.</p>
            <div class="path">
              <code>{where}</code>
              <button class="btn sm" onclick={() => void copyPath()} title="Copier le chemin">{copied ? 'Copié' : 'Copier'}</button>
            </div>
            <ul class="points">
              <li><Icon name="archive" size={16} /><span><strong>Sauvegarde :</strong> Paramètres, puis Données. Une sauvegarde est vérifiée avant d'être restaurée.</span></li>
              <li><Icon name="download" size={16} /><span><strong>Export :</strong> toutes vos notes en Markdown, lisibles sans NoteCore.</span></li>
              <li><Icon name="share" size={16} /><span><strong>Partage :</strong> envoyez des notes à un camarade par fichier ou sur le Wi-Fi local, sans Internet.</span></li>
              <li><Icon name="database" size={16} /><span><strong>Vos notes restent chez vous :</strong> ni compte, ni télémétrie, ni synchronisation.</span></li>
            </ul>
          {/if}
        </div>
      {/key}
    </div>

    <footer>
      <div class="steps" role="tablist" aria-label="Étapes du guide">
        {#each STEPS as s, i (s.id)}
          <button role="tab" aria-selected={i === step} onclick={() => (step = i)}>{s.label}</button>
        {/each}
      </div>
      {#if last}
        <button class="btn" onclick={() => void createSample()} title="Avec trois cartes de révision à essayer">Créer une note d'exemple</button>
      {/if}
      <button class="btn primary" onclick={next}>{last ? 'Commencer' : 'Suivant'}</button>
    </footer>
  </div>
</div>

<style>
  .guide {
    --dialog-w: 48rem;
    position: relative;
    height: min(36rem, calc(100vh - 2rem));
  }
  .skip {
    position: absolute;
    top: 0.8rem;
    right: 0.8rem;
    z-index: 1;
    color: var(--text-soft);
  }
  .stage {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 2.8rem 2.8rem 1.5rem;
  }
  .slide {
    display: grid;
    gap: 1rem;
  }
  h2 {
    margin: 0;
    max-width: 30rem;
    font-family: var(--font-heading);
    font-size: 2rem;
    font-weight: 700;
    letter-spacing: -0.03em;
    line-height: 1.12;
  }
  .lead {
    margin: 0;
    max-width: 36rem;
    color: var(--text-soft);
    font-size: 1rem;
    line-height: 1.55;
    text-wrap: pretty;
  }
  .points {
    display: grid;
    gap: 0.7rem;
    margin: 0.5rem 0 0;
    padding: 0;
    list-style: none;
  }
  .demo {
    display: grid;
    height: 18px;
    margin-top: 0.15rem;
    color: var(--accent-text);
  }
  .points li {
    display: grid;
    grid-template-columns: 16px 1fr;
    gap: 0.8rem;
    align-items: start;
    line-height: 1.5;
  }
  .points .legend {
    grid-template-columns: 90px 1fr;
  }
  .points > li:not(.legend) > :global(svg) {
    margin-top: 0.15rem;
    color: var(--text-faint);
  }

  .shelf {
    display: flex;
    gap: 0.8rem;
  }
  .shelf span {
    width: 7.2rem;
    height: 5rem;
    padding: 0.6rem 0.5rem 0 1rem;
    border-radius: 2px 6px 6px 2px;
    background: var(--cover);
    box-shadow: inset 7px 0 0 oklch(0 0 0 / 0.18);
  }
  .shelf b {
    display: block;
    padding: 0.2rem 0.4rem;
    border-radius: 2px;
    background: oklch(0.99 0.002 250);
    color: oklch(0.25 0.026 250);
    font-size: var(--t-xs);
    font-weight: 600;
  }

  .example {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.6rem;
  }
  .example > div {
    padding: 0.9rem 1.1rem;
    border-radius: var(--radius);
    background: var(--panel);
    line-height: 1.5;
  }
  .example p {
    margin: 0.4rem 0 0;
  }
  .blank {
    display: inline-block;
    min-width: 3.5em;
    height: 1em;
    vertical-align: -0.15em;
    border-bottom: 2px solid var(--accent-text);
    background: var(--accent-soft);
  }

  .path {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.8rem;
    padding: 0.5rem 0.5rem 0.5rem 1rem;
    border-radius: var(--radius);
    background: var(--code-bg);
  }
  .path code {
    padding: 0;
    background: none;
    overflow-wrap: anywhere;
    user-select: all;
  }

  footer {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.8rem 1.4rem 0.8rem 2.2rem;
    border-top: 1px solid var(--border);
  }
  .steps {
    display: flex;
    margin-right: auto;
  }
  .steps button {
    height: 30px;
    padding: 0 0.6rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-faint);
    font: inherit;
    font-size: var(--t-sm);
    white-space: nowrap;
    cursor: pointer;
  }
  .steps button:hover {
    color: var(--text);
  }
  .steps button[aria-selected='true'] {
    color: var(--text);
    font-weight: 650;
  }

  @media (max-width: 640px) {
    .stage {
      padding: 2.8rem 1.4rem 1rem;
    }
    .example {
      grid-template-columns: 1fr;
    }
    .steps {
      display: none;
    }
    footer {
      justify-content: flex-end;
    }
  }
</style>
