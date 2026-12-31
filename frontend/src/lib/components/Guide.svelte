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
  import { SAMPLE_NOTE } from '../utils/sampleNote.ts';
  import { tr } from '../i18n.ts';

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = isMac ? '⌘' : 'Ctrl';

  const STEPS = [
    { id: 'welcome', label: tr('Welcome') },
    { id: 'write', label: tr('Write') },
    { id: 'find', label: tr('Organize') },
    { id: 'review', label: tr('Review') },
    { id: 'data', label: tr('Your data') }
  ] as const;

  let step = $state(0);
  let info = $state<AppInfo | null>(null);
  let copied = $state(false);

  const last = $derived(step === STEPS.length - 1);

  const SAMPLE_TITLE = tr('Welcome to NoteCore');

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
    if (created) updateNote(created.id, { title: SAMPLE_TITLE, content: SAMPLE_NOTE, tags: ['guide'] });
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
    <button class="btn ghost sm skip" onclick={finish} title={tr('Close the guide (Esc)')}>{tr('Skip')}</button>

    <div class="stage">
      {#key step}
        <div class="slide">
          {#if step === 0}
            <Brand size={44} />
            <h2 id="guide-title">{tr('A notebook that stays with you.')}</h2>
            <p class="lead">
              {tr('NoteCore keeps your notes and ideas in Markdown, with no account and no server. Everything works offline, and it helps you remember what you write.')}
            </p>
            <ul class="points">
              <li><Icon name="database" size={16} /><span><strong>{tr('Local.')}</strong> {tr('Your notes are on this computer, nowhere else.')}</span></li>
              <li><Icon name="layers" size={16} /><span><strong>{tr('Made for learning.')}</strong> {tr('Turn a sentence into a review card.')}</span></li>
              <li><Icon name="archive" size={16} /><span><strong>{tr('Safe.')}</strong> {tr('Verified backups, and Markdown exports you can read anywhere.')}</span></li>
            </ul>
          {:else if step === 1}
            <h2 id="guide-title">{tr('Write. Saving takes care of itself.')}</h2>
            <p class="lead">
              {tr('The note looks the way it will read, and the bar above the text formats it. At the top right, see it as Markdown, as a finished page or as a mind map.')}
            </p>
            <ul class="points">
              <li><Icon name="type" size={16} /><span>{tr('Know Markdown? Type it:')} <code>#</code> {tr('and a space make a heading,')} <code>-</code> {tr('a list. The symbols disappear at once.')}</span></li>
              <li><Icon name="paperclip" size={16} /><span>{tr('The menu')} <strong>{tr('Insert')}</strong> {tr('adds an image, a file, a table, a code block.')}</span></li>
              <li><Icon name="undo" size={16} /><span><kbd>{mod}</kbd> <kbd>Z</kbd> {tr('undoes,')} <kbd>{mod}</kbd> <kbd>B</kbd> {tr('makes text bold,')} <kbd>{mod}</kbd> <kbd>\</kbd> {tr('leaves only the text on screen.')}</span></li>
            </ul>
          {:else if step === 2}
            <h2 id="guide-title">{tr('Folders, one search, nothing else to learn.')}</h2>
            <p class="lead">
              {tr('Each folder has a color that follows it through lists and search. To change it, open its menu')} <strong>⋯</strong>.
            </p>
            <ul class="points">
              <li><Icon name="folder-plus" size={16} /><span><strong>{tr('New folder')}</strong>{tr(', empty or from a template: project, research, team, course.')}</span></li>
              <li><Icon name="inbox" size={16} /><span>{tr('A note without a folder waits in')} <strong>{tr('Unsorted')}</strong>{tr(', with a suggested folder.')}</span></li>
              <li><Icon name="search" size={16} /><span><kbd>{mod}</kbd> <kbd>K</kbd> {tr('finds a note by its title or content, or by a tag typed as #tag, and runs every action.')}</span></li>
              <li><Icon name="sliders" size={16} /><span>{tr('{n} fonts, light or dark theme, text size: all in the settings.', { n: FONTS.length })}</span></li>
            </ul>
          {:else if step === 3}
            <h2 id="guide-title">{tr('Write a card, NoteCore plans the review.')}</h2>
            <p class="lead">
              {tr('Select a word, then “Card” to hide it. With nothing selected, “Card” asks for a question and its answer. Everything stays in the note.')}
            </p>
            <div class="example">
              <div>
                <strong>{tr('You write')}</strong>
                <p>{tr('The')} <mark class="hidden-word">{tr('kernel')}</mark> {tr('manages processes.')}</p>
                <p class="qa"><b>{tr('Which key flips a card?')}</b><br />{tr('Space')}</p>
              </div>
              <div>
                <strong>{tr('You review')}</strong>
                <p>{tr('The')} <span class="blank"></span> {tr('manages processes.')}</p>
                <p>{tr('Which key flips a card?')}</p>
              </div>
            </div>
            <ul class="points">
              <li><Icon name="play" size={16} /><span>{tr('“Review”, on the left, starts the session.')} <kbd>{tr('Space')}</kbd> {tr('flips,')} <kbd>1</kbd>–<kbd>4</kbd> {tr('answer.')}</span></li>
              <li class="legend">
                <span class="demo"><MemorySquares values={[1, 0.85, 0.7, 0.55, null]} /></span>
                <span>{tr('Each card is a square:')} <strong>{tr('full')}</strong>{tr(', you know it; it')} <strong>{tr('shrinks')}</strong> {tr('as you forget;')} <strong>{tr('empty')}</strong>{tr(', it is still to be learned. On Home, a slider shows what will be left on a given date.')}</span>
              </li>
              <li><Icon name="rotate" size={16} /><span>{tr('The FSRS algorithm spaces reviews according to your answers, on this computer.')}</span></li>
            </ul>
          {:else}
            <h2 id="guide-title">{tr('Everything is in one folder.')}</h2>
            <p class="lead">{tr('This is where NoteCore keeps your database. Updating or uninstalling the application never touches it.')}</p>
            <div class="path">
              <code>{where}</code>
              <button class="btn sm" onclick={() => void copyPath()} title={tr('Copy the path')}>{copied ? tr('Copied') : tr('Copy')}</button>
            </div>
            <ul class="points">
              <li><Icon name="archive" size={16} /><span><strong>{tr('Backup:')}</strong> {tr('Settings, then Data. A backup is checked before it is restored.')}</span></li>
              <li><Icon name="download" size={16} /><span><strong>{tr('Export:')}</strong> {tr('all your notes in Markdown, readable without NoteCore.')}</span></li>
              <li><Icon name="share" size={16} /><span><strong>{tr('Share:')}</strong> {tr('send notes as a file or over the local Wi-Fi, without the Internet.')}</span></li>
              <li><Icon name="database" size={16} /><span><strong>{tr('Your notes stay with you:')}</strong> {tr('no account, no telemetry, nothing sent anywhere.')}</span></li>
            </ul>
          {/if}
        </div>
      {/key}
    </div>

    <footer>
      <div class="steps" role="tablist" aria-label={tr('Guide steps')}>
        {#each STEPS as s, i (s.id)}
          <button role="tab" aria-selected={i === step} onclick={() => (step = i)}>{s.label}</button>
        {/each}
      </div>
      {#if last}
        <button class="btn" onclick={() => void createSample()} title={tr('With three review cards to try')}>{tr('Create a sample note')}</button>
      {/if}
      <button class="btn primary" onclick={next}>{last ? tr('Get started') : tr('Next')}</button>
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
  .hidden-word {
    padding: 0.05em 0.2em;
    border-bottom: 2px solid var(--signal-line);
    background: var(--mark-bg);
    color: inherit;
  }
  .blank {
    display: inline-block;
    min-width: 3.5em;
    height: 1em;
    vertical-align: -0.15em;
    border-bottom: 2px solid var(--signal-line);
    background: var(--mark-bg);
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
