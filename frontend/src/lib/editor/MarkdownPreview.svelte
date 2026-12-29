<script lang="ts">
  import { renderMarkdown, renderMarkdownMath } from './markdown';
  import { api } from '../api/client';
  import { display } from '../stores/display';
  import { notes } from '../stores/workspace';
  import { resolveNoteByTitle } from '../wiki';
  import type { Note } from '../api/types';
  import type katex from 'katex';
  import { tr } from '../i18n.ts';

  /** Contenu Markdown brut de la note. */
  let { content = '', onTaskToggle, onWikiLink }: { content?: string; onTaskToggle?: (index: number) => void; onWikiLink?: (noteId: string) => void } = $props();

  // Notes actives pour la résolution des liens [[…]] : le store les
  // contient toutes, aucune requête n'est nécessaire.
  let allNotes = $state<Note[]>([]);
  $effect(() => {
    allNotes = $notes;
  });

  // Le rendu reparse tout le document : on attend une courte pause de
  // frappe avant de relancer le moteur, pour que l'aperçu suive sans
  // recalculer à chaque touche (notes longues).
  let debounced = $state<string | undefined>(undefined);
  $effect(() => {
    const c = content;
    if (debounced === undefined || c === debounced) {
      debounced = c;
      return;
    }
    const timer = setTimeout(() => (debounced = c), 120);
    return () => clearTimeout(timer);
  });

  // KaTeX n'est chargé qu'à la demande (réglage « latex ») : le moteur
  // et ses polices ne pèsent rien tant que l'option est éteinte.
  let katexMod = $state<typeof katex | null>(null);
  $effect(() => {
    if (!$display.latex || katexMod) return;
    void Promise.all([import('katex'), import('katex/dist/katex.min.css')])
      .then(([m]) => (katexMod = m.default ?? m))
      .catch(() => undefined);
  });

  const html = $derived.by(() => {
    const src = debounced ?? content;
    if (!$display.latex || !katexMod) return renderMarkdown(src);
    return renderMarkdownMath(src, katexMod);
  });

  let container = $state<HTMLElement | null>(null);

  /** Clic sur une case à cocher : on empêche la bascule native (le
   *  contenu source est la vérité, pas le HTML rendu) et on remonte
   *  l'index de la case au composant. */
  function onPreviewClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;

    // Lien « wiki » [[…]] : résolution par titre, puis ouverture de la note.
    const wiki = t.closest<HTMLAnchorElement>('a.md-wikilink');
    if (wiki) {
      e.preventDefault();
      const target = wiki.dataset.wikilink ?? '';
      const note = resolveNoteByTitle(target, allNotes);
      if (note) onWikiLink?.(note.id);
      return;
    }

    const input = t.closest('label.md-task')?.querySelector('input');
    if (!input) return;
    e.preventDefault();
    const i = Number(input.dataset.task);
    if (Number.isInteger(i)) onTaskToggle?.(i);
  }

  // Écoute déléguée posée une fois par montage du rendu : les cases à
  // cocher sont recréées à chaque rendu ({@html}), un gestionnaire par
  // élément ne survivrait pas.
  $effect(() => {
    const root = container;
    if (!root) return;
    root.addEventListener('click', onPreviewClick);
    return () => root.removeEventListener('click', onPreviewClick);
  });

  function base64ToBlob(base64: string, mime: string): Blob {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function missingNode(label: string): HTMLElement {
    const span = document.createElement('span');
    span.className = 'md-attachment-missing';
    span.textContent = tr('Attachment unavailable: {name}', { name: label });
    return span;
  }

  // Après chaque rendu : on numérote les cases à cocher dans l'ordre
  // d'apparition (l'index sert à retrouver la ligne source à basculer),
  // on marque les liens [[…]] résolus ou morts, et on résout les images
  // de pièces jointes depuis le backend (les octets ne sont pas dans le
  // Markdown). Une pièce jointe n'est rendue en image que si son type
  // est bien `image/*` (ADR-006).
  $effect(() => {
    void html; // rejouer quand le rendu change
    void allNotes; // et quand la liste des notes change (liens [[…]])
    const root = container;
    if (!root) return;

    let live = true;
    const created: string[] = [];

    root.querySelectorAll<HTMLInputElement>('label.md-task input').forEach((input, i) => {
      input.disabled = false;
      input.dataset.task = String(i);
    });

    // Liens [[…]] : marque les cibles introuvables (style « lien mort »)
    // et mémorise la note résolue pour le survol.
    root.querySelectorAll<HTMLAnchorElement>('a.md-wikilink').forEach((a) => {
      const note = resolveNoteByTitle(a.dataset.wikilink ?? '', allNotes);
      a.classList.toggle('md-wikilink-missing', !note);
      if (note) {
        a.dataset.noteId = note.id;
        a.title = note.title;
      } else {
        delete a.dataset.noteId;
        a.title = tr('No note has this title');
      }
    });

    root.querySelectorAll<HTMLImageElement>('img[data-attachment]').forEach((img) => {
      const id = img.dataset.attachment;
      if (!id) return;
      api
        .readAttachment(id)
        .then((data) => {
          if (!live) return;
          if (!data.mime.startsWith('image/')) {
            img.replaceWith(missingNode(img.alt || id));
            return;
          }
          const url = URL.createObjectURL(base64ToBlob(data.dataBase64, data.mime));
          created.push(url);
          img.src = url;
        })
        .catch(() => {
          if (live) img.replaceWith(missingNode(img.alt || id));
        });
    });

    return () => {
      live = false;
      for (const url of created) URL.revokeObjectURL(url);
    };
  });
</script>

<!-- Le rendu est produit exclusivement par notre moteur (markdown.ts) :
     il est échappé puis balisé, sans HTML entrant ({@html} est sûr ici). -->
<div class="md-preview" bind:this={container}>
  {@html html}
</div>

<style>
  .md-preview {
    font-family: var(--editor-font);
    font-size: calc(var(--editor-font-size) * 1.02);
    font-weight: var(--editor-weight);
    letter-spacing: var(--editor-spacing);
    text-align: var(--editor-align);
    hyphens: auto;
    line-height: var(--editor-line-height);
    color: var(--text);
    overflow-wrap: break-word;
  }

  /* Les titres restent en sans : la structure visuelle se voit,
     la prose garde la voix choisie par l'utilisateur. */
  .md-preview :global(h1),
  .md-preview :global(h2),
  .md-preview :global(h3),
  .md-preview :global(h4) {
    font-family: var(--font-heading);
  }

  .md-preview :global(h1) {
    font-size: 1.35rem;
    margin: 1.1em 0 0.4em;
    padding-bottom: 0.3em;
    border-bottom: 1px solid var(--border);
  }
  .md-preview :global(h1:first-child) {
    margin-top: 0;
  }
  .md-preview :global(h2) {
    font-size: 1.12rem;
    margin: 1em 0 0.35em;
  }
  .md-preview :global(h3),
  .md-preview :global(h4) {
    font-size: 0.98rem;
    margin: 0.9em 0 0.3em;
  }

  .md-preview :global(p) {
    margin: var(--editor-para) 0;
  }

  .md-preview :global(ul),
  .md-preview :global(ol) {
    margin: 0.5em 0;
    padding-left: 1.5em;
  }
  .md-preview :global(li) {
    margin: 0.2em 0;
  }

  .md-preview :global(blockquote) {
    margin: 0.7em 0;
    padding: 0.6em 1.1em;
    background: var(--panel);
    border-radius: var(--radius);
    font-style: italic;
    color: var(--text-soft);
  }
  .md-preview :global(blockquote p) {
    margin: 0.2em 0;
  }

  .md-preview :global(pre) {
    background: var(--code-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.8em 1em;
    overflow-x: auto;
    font-family: var(--font-mono);
    font-size: 0.86rem;
    line-height: 1.5;
    margin: 0.7em 0;
  }

  .md-preview :global(code.md-inline) {
    background: var(--code-bg);
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 0.08em 0.35em;
    font-family: var(--font-mono);
    font-size: 0.85em;
  }

  .md-preview :global(mark) {
    background: var(--mark-bg);
    border-radius: 3px;
    padding: 0 0.15em;
    color: inherit;
  }

  /* Trou de révision : la réponse reste lisible dans la note. */
  .md-preview :global(.md-cloze) {
    padding: 0 0.25em;
    border-bottom: 2px solid var(--signal-line);
    border-radius: 3px 3px 0 0;
    background: var(--mark-bg);
    color: inherit;
  }

  .md-preview :global(a) {
    color: var(--accent-text);
  }

  /* Lien « wiki » [[note]] : souligné pointillé comme une référence ;
     la cible introuvable est estompée et pointillée. */
  .md-preview :global(a.md-wikilink) {
    text-decoration-style: dotted;
    text-underline-offset: 0.18em;
    cursor: pointer;
  }
  .md-preview :global(a.md-wikilink-missing) {
    color: var(--text-faint);
    text-decoration-style: dashed;
  }

  .md-preview :global(img.md-image) {
    display: block;
    max-width: 100%;
    height: auto;
    margin: 0.8em auto;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--code-bg);
  }

  .md-preview :global(img.md-attachment:not([src])),
  .md-preview :global(img.md-attachment[src='']) {
    min-height: 2.5rem;
  }

  .md-preview :global(a.md-attachment-link) {
    color: var(--accent-text);
    text-decoration-style: dotted;
    cursor: pointer;
  }

  .md-preview :global(.md-attachment-missing) {
    display: inline-block;
    padding: 0.15em 0.5em;
    border: 1px dashed var(--border);
    border-radius: var(--radius-sm);
    color: var(--text-faint);
    font-size: 0.85em;
  }

  .md-preview :global(table) {
    border-collapse: collapse;
    margin: 0.8em 0;
    max-width: 100%;
    display: block;
    overflow-x: auto;
    font-size: 0.92em;
  }
  .md-preview :global(th),
  .md-preview :global(td) {
    border: 1px solid var(--border);
    padding: 0.35em 0.7em;
    text-align: left;
  }
  .md-preview :global(th) {
    background: var(--code-bg);
    font-family: var(--font-ui);
    font-weight: 600;
  }

  .md-preview :global(hr) {
    border: none;
    border-top: 1px solid var(--border);
    margin: 1.2em 0;
  }

  /* La case tient lieu de puce, comme dans l'éditeur. */
  .md-preview :global(li:has(> label.md-task)) {
    list-style: none;
  }
  .md-preview :global(li > label.md-task) {
    margin-left: -1.4em;
  }
  .md-preview :global(label.md-task) {
    display: inline-flex;
    align-items: baseline;
    gap: 0.45em;
  }
</style>
