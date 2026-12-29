<script lang="ts">
  /**
   * L'éditeur de texte d'une note. On y voit la note telle qu'elle se lit :
   * les symboles du Markdown restent dans le fichier, pas à l'écran.
   * `source` les montre, pour qui veut écrire le Markdown lui-même.
   */
  import { onMount } from 'svelte';
  import { EditorSelection, EditorState, Prec, Transaction, type StateCommand } from '@codemirror/state';
  import { drawSelection, EditorView, keymap, placeholder as hint } from '@codemirror/view';
  import { deleteGroupBackward, deleteGroupForward, standardKeymap } from '@codemirror/commands';
  import type katex from 'katex';
  import { api } from '../../api/client';
  import { nextClozeNumber } from '../../utils/cards';
  import { duration } from '../../utils/motion';
  import { apply, backspace, deleteForward, enter, format, indent, leaveLastBlock, lineStyle, move, pending, skip } from './commands';
  import { blockAt, blocksField, contentStart, core, foreign, lineSpans, mathOn, region, settled, settleHeld } from './core';
  import { dress } from './dress';
  import { activeTypes, clearTypes, hide, linkTo, styleOf, type LineStyle, type Target } from './edit';
  import type { Span, SpanType } from './inline';
  import { enterTable } from './tableWidget';
  import { suggestNotes, type Choice } from './suggest';
  import { services, type Services } from './widgets';

  export interface Look {
    types: Set<SpanType>;
    style: LineStyle;
  }

  let {
    value,
    source = false,
    spellcheck,
    latex,
    label,
    placeholder = '',
    onchange,
    onblur,
    onundo,
    onredo,
    onlook,
    onspan,
    oncard,
    onlink,
    onnote,
    onsuggest
  }: {
    value: string;
    source?: boolean;
    spellcheck: boolean;
    latex: boolean;
    label: string;
    placeholder?: string;
    /** `typing` : simple frappe, à grouper avec la précédente dans l'historique. */
    onchange: (value: string, typing: boolean) => void;
    onblur: () => void;
    onundo: () => void;
    onredo: () => void;
    /** Mise en forme sous le curseur, pour la barre d'outils. */
    onlook: (look: Look) => void;
    /** Carte ou lien désigné par un clic ; `null` quand le curseur en sort. */
    onspan: (span: Span | null) => void;
    /** Raccourcis dont la saisie se fait hors du texte. */
    oncard: () => void;
    onlink: () => void;
    /** Clic sur le lien vers une autre note, dans une case de tableau. */
    onnote: (title: string) => void;
    /** Notes à proposer pour ce début de titre. */
    onsuggest: (query: string) => Choice[];
  } = $props();

  let host: HTMLElement;
  let view: EditorView | undefined;

  const unix = (text: string): string => text.replace(/\r\n?/g, '\n');

  // --- images jointes et formules -----------------------------------------
  const images = new Map<string, Promise<string | null>>();
  async function readImage(id: string): Promise<string | null> {
    try {
      const data = await api.readAttachment(id);
      if (!data.mime.startsWith('image/')) return null;
      const bytes = Uint8Array.from(atob(data.dataBase64), (c) => c.charCodeAt(0));
      return URL.createObjectURL(new Blob([bytes], { type: data.mime }));
    } catch {
      return null;
    }
  }
  const image = (id: string): Promise<string | null> => {
    const known = images.get(id) ?? readImage(id);
    images.set(id, known);
    return known;
  };
  const provide = (engine: typeof katex | null): Services => ({ image, katex: engine, note: (title) => onnote(title), suggest: (query) => onsuggest(query), undo: () => onundo(), redo: () => onredo() });

  /** Commandes qui n'ont de sens que si les symboles sont cachés. */
  const byWord =
    (forward: boolean): ((v: EditorView) => boolean) =>
    (v) => {
      const { main } = v.state.selection;
      if (!main.empty) return false;
      const at = skip(v.state, main.head, forward);
      if (!forward && at <= contentStart(v.state, v.state.doc.lineAt(at))) return backspace(v);
      if (at !== main.head) v.dispatch({ selection: { anchor: at } });
      return forward ? deleteGroupForward(v) : deleteGroupBackward(v);
    };
  const vertical =
    (down: boolean): ((v: EditorView) => boolean) =>
    (v) => {
      const { main } = v.state.selection;
      if (!main.empty) return false;
      const line = v.state.doc.lineAt(main.head);
      const near = line.number + (down ? 1 : -1);
      const b = v.state.field(blocksField)[near - 1];
      if (b?.kind === 'table') {
        const to = v.moveVertically(main, down).head;
        if (to < line.from || to > line.to) return enterTable(v, v.state.doc.line(b.start + 1).from, !down);
      }
      return down && leaveLastBlock(v);
    };

  function config(engine: typeof katex | null) {
    const keys = [
      { key: 'Mod-b', run: format('strong') },
      { key: 'Mod-i', run: format('em') },
      { key: 'Mod-j', run: () => (oncard(), true) },
      { key: 'Mod-l', run: () => (onlink(), true) },
      { key: 'Enter', run: enter },
      { key: 'Tab', run: indent(false), shift: indent(true) },
      // Échap rend la touche Tab à la navigation : le champ n'est pas un piège au clavier.
      { key: 'Escape', run: (v: EditorView) => (v.contentDOM.blur(), true) }
    ];
    const whileHidden = [
      { key: 'Backspace', run: backspace, shift: backspace },
      { key: 'Delete', run: deleteForward },
      { key: 'Mod-Backspace', run: byWord(false) },
      { key: 'Mod-Delete', run: byWord(true) },
      { key: 'ArrowLeft', run: move(false, false, false), shift: move(false, true, false) },
      { key: 'ArrowRight', run: move(true, false, false), shift: move(true, true, false) },
      { key: 'Mod-ArrowLeft', run: move(false, false, true), shift: move(false, true, true) },
      { key: 'Mod-ArrowRight', run: move(true, false, true), shift: move(true, true, true) },
      { key: 'ArrowDown', run: vertical(true) },
      { key: 'ArrowUp', run: vertical(false) }
    ];
    return [
      core(latex, source),
      services.of(provide(engine)),
      source ? [] : dress,
      drawSelection({ cursorBlinkRate: 1060 }),
      EditorView.lineWrapping,
      hint(placeholder),
      EditorView.contentAttributes.of({
        'aria-label': label,
        spellcheck: String(spellcheck),
        autocorrect: spellcheck ? 'on' : 'off',
        autocapitalize: 'sentences'
      }),
      suggestNotes((query) => onsuggest(query)),
      Prec.high(keymap.of(source ? keys : [...keys, ...whileHidden])),
      keymap.of(standardKeymap),
      EditorView.domEventHandlers({
        blur: () => onblur(),
        // Le navigateur livre le dernier caractère juste après l'événement.
        compositionend: (_e, v) => void setTimeout(() => !v.compositionStarted && settleHeld(v)),
        // Lu ici plutôt que dans les raccourcis : Maj et Verr. Maj changent la lettre reçue.
        keydown: (e) => {
          const key = e.key.toLowerCase();
          if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y')) return false;
          e.preventDefault();
          if (key === 'y' || e.shiftKey) onredo();
          else onundo();
          return true;
        }
      }),
      EditorView.updateListener.of((u) => {
        const outside = u.transactions.some((tr) => tr.annotation(foreign));
        if (u.docChanged && !outside) {
          const event = u.transactions.at(-1)?.annotation(Transaction.userEvent) ?? '';
          onchange(u.state.doc.toString(), /^(input(\.type.*)?|delete.*)$/.test(event));
        }
        if (u.docChanged || u.selectionSet || u.transactions.some((tr) => tr.effects.length)) report(u.state);
        if (u.docChanged || u.selectionSet) {
          const click = u.transactions.some((tr) => tr.isUserEvent('select.pointer'));
          onspan(click && !source ? spanAt(u.state) : null);
        }
      })
    ];
  }

  function report(state: EditorState): void {
    const { from, to } = state.selection.main;
    const r = region(state, from, to);
    const types = activeTypes(r.text, r.blocks, from - r.from, to - r.from, state.facet(mathOn));
    for (const type of pending(state)) types.add(type);
    onlook({ types, style: styleOf(blockAt(state, state.doc.lineAt(from))) });
  }

  const PANELS = new Set<SpanType>(['cloze', 'link', 'wiki']);
  /** Carte ou lien le plus étroit autour du curseur. */
  function spanAt(state: EditorState): Span | null {
    const { head, empty } = state.selection.main;
    if (!empty) return null;
    return lineSpans(state, state.doc.lineAt(head)).filter((s) => PANELS.has(s.type) && s.openTo <= head && s.closeFrom >= head).at(-1) ?? null;
  }

  onMount(() => {
    const start = (engine: typeof katex | null): EditorState => {
      const doc = view?.state.doc ?? unix(value);
      const state = EditorState.create({ doc, extensions: config(engine) });
      const at = view ? view.state.selection : EditorSelection.single(contentStart(state, state.doc.line(1)));
      return EditorState.create({ doc, selection: at, extensions: config(engine) });
    };
    const editor = new EditorView({ state: start(null), parent: host });
    view = editor;
    report(editor.state);
    // Le moteur de formules est lourd : chargé seulement si le réglage est actif.
    if (latex && !source) {
      void Promise.all([import('katex'), import('katex/dist/katex.min.css')])
        .then(([m]) => view?.setState(start(m.default ?? m)))
        .catch(() => undefined);
    }
    return () => {
      view = undefined;
      editor.destroy();
      for (const url of images.values()) void url.then((u) => u && URL.revokeObjectURL(u));
    };
  });

  // La note a changé ailleurs : seul ce qui diffère est remplacé, le curseur reste en place.
  $effect(() => {
    const next = unix(value);
    if (!view) return;
    const now = view.state.doc.toString();
    if (now === next) return;
    let start = 0;
    let end = 0;
    const max = Math.min(now.length, next.length);
    while (start < max && now[start] === next[start]) start++;
    while (end < max - start && now[now.length - 1 - end] === next[next.length - 1 - end]) end++;
    view.dispatch({
      changes: { from: start, to: now.length - end, insert: next.slice(start, next.length - end) },
      annotations: [foreign.of(true), settled.of(true)]
    });
  });

  // --- commandes de la barre d'outils ---------------------------------------
  function run(command: StateCommand): boolean {
    if (!view) return false;
    const done = command(view);
    view.focus();
    return done;
  }

  /** Le passage qu'on vient de marquer se surligne de gauche à droite. */
  function stroke(from: number, to: number): void {
    if (!view) return;
    for (const el of view.contentDOM.querySelectorAll('.cm-mark, .cm-cloze')) {
      const at = view.posAtDOM(el);
      if (at < from || at > to) continue;
      el.animate([{ backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%' }], {
        duration: duration(280),
        easing: 'cubic-bezier(0.2, 0, 0, 1)'
      });
    }
  }

  export function toggle(type: SpanType): void {
    const picked = view?.state.selection.main;
    const before = view?.state.doc.length ?? 0;
    const done = run(format(type));
    // Des symboles en plus : on vient de marquer, pas d'effacer.
    if (done && type === 'mark' && picked && !picked.empty && view!.state.doc.length > before) stroke(picked.from, picked.to + 4);
  }
  export const setStyle = (style: LineStyle): void => void run(lineStyle(style));
  export const clear = (): void => void run(apply(clearTypes));
  export const focus = (): void => view?.focus();

  /** Y a-t-il du texte choisi ? */
  export const hasSelection = (): boolean => !!view && !view.state.selection.main.empty;

  /** Où poser une petite fenêtre à côté du curseur. */
  export function caretBox(at?: number): { left: number; top: number; bottom: number } | null {
    const box = view?.coordsAtPos(at ?? view.state.selection.main.from);
    return box ? { left: box.left, top: box.top, bottom: box.bottom } : null;
  }

  export function setCaret(at: number): void {
    if (!view) return;
    view.focus();
    view.dispatch({ selection: { anchor: Math.min(at, view.state.doc.length) }, scrollIntoView: true });
  }

  /** Cache les mots choisis dans une carte ; `false` s'il n'y avait rien à cacher. */
  export function hideSelection(): boolean {
    if (!view) return false;
    const { from } = view.state.selection.main;
    const n = nextClozeNumber(view.state.doc.toString());
    const done = apply((text, blocks, from, to, math) => hide(text, blocks, from, to, n, math))(view);
    // La suite de la phrase s'écrit après la carte, pas dedans.
    if (done) {
      view.dispatch({ selection: { anchor: skip(view.state, view.state.selection.main.to, true) } });
      stroke(from, view.state.selection.main.head);
    }
    view.focus();
    return done;
  }

  export const spanAtCaret = (): Span | null => (view ? spanAt(view.state) : null);

  export const link = (target: Target): void => void run(apply((text, blocks, from, to, math) => linkTo(text, blocks, from, to, target, math)));

  /** Change ce que cachent les symboles d'un passage : indice, adresse. */
  export function setSpanEnd(span: Span, end: string): void {
    view?.dispatch({
      changes: { from: span.closeFrom, to: span.to, insert: end },
      annotations: [settled.of(true), Transaction.userEvent.of('input.format')]
    });
  }

  /** Enlève une carte ou un lien ; le texte reste. */
  export function unwrap(span: Span): void {
    if (!view) return;
    const text = view.state.sliceDoc(span.openTo, span.closeFrom);
    view.dispatch({
      changes: { from: span.from, to: span.to, insert: text },
      selection: { anchor: span.from + text.length },
      annotations: [settled.of(true), Transaction.userEvent.of('input.format')]
    });
    view.focus();
  }

  /** Ajoute un fragment au curseur, dans la phrase. */
  export function insert(text: string): void {
    if (!view) return;
    view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.format', scrollIntoView: true });
    view.focus();
  }

  /** Ajoute un bloc sur ses propres lignes ; `caret` y place le curseur. */
  export function insertBlock(text: string, caret = text.length): void {
    if (!view) return;
    const { state } = view;
    // Jamais au milieu d'un bloc de code : après lui.
    const line = state.doc.line(blockAt(state, state.doc.lineAt(state.selection.main.to)).end + 1);
    const empty = line.text.trim() === '';
    const last = line.number === state.doc.lines && !text.endsWith('\n');
    const before = empty ? '' : '\n';
    view.dispatch({
      changes: { from: empty ? line.from : line.to, to: line.to, insert: before + text + (last ? '\n' : '') },
      selection: { anchor: (empty ? line.from : line.to) + before.length + Math.min(caret, text.length + (last ? 1 : 0)) },
      annotations: [settled.of(true), Transaction.userEvent.of('input.format')],
      scrollIntoView: true
    });
    view.focus();
  }

  /** Met les lignes choisies dans un bloc de code, ou en ouvre un vide. */
  export function insertCode(): void {
    if (!view) return;
    if (!hasSelection()) return insertBlock('```\n\n```', 4);
    const { from, to } = view.state.selection.main;
    const r = region(view.state, from, to);
    view.dispatch({
      changes: { from: r.from, to: r.to, insert: `\`\`\`\n${r.text}\n\`\`\`` },
      selection: { anchor: r.from + 4 + r.text.length },
      annotations: [settled.of(true), Transaction.userEvent.of('input.format')]
    });
    view.focus();
  }

  /** Ajoute un tableau vide et ouvre sa première case. */
  export function insertTable(): void {
    insertBlock('|  |  |\n| --- | --- |\n|  |  |', 0);
    if (!view) return;
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    const b = blockAt(view.state, line);
    const from = view.state.doc.line(b.start + 1).from;
    requestAnimationFrame(() => view && enterTable(view, from, false));
  }
</script>

<div class="live" class:source bind:this={host}></div>

<style>
  .live {
    height: 100%;
  }
  .live :global {
    .cm-editor {
      height: 100%;
      color: var(--text);
    }
    .cm-editor.cm-focused {
      outline: none;
    }
    .cm-scroller {
      overflow: auto;
      font-family: var(--editor-font);
      font-size: var(--editor-font-size);
      font-weight: var(--editor-weight);
      letter-spacing: var(--editor-spacing);
      line-height: var(--editor-line-height);
    }
    .cm-content {
      padding: 1rem var(--beside, 0) 4rem;
      caret-color: var(--text);
      text-align: var(--editor-align);
      tab-size: 2;
    }
    .cm-line {
      padding: 0 0.9rem;
      overflow-wrap: anywhere;
    }
    .cm-placeholder {
      color: var(--text-faint);
    }
    .cm-cursor {
      border-left: 1.5px solid var(--text);
    }
    .cm-selectionBackground,
    .cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground {
      background: var(--selection);
    }

    /* Une ligne vide sépare deux paragraphes : elle n'en prend pas la place. */
    .cm-blank {
      line-height: 1.15;
    }

    /* --- titres --- */
    .cm-h {
      font-family: var(--font-heading);
      font-weight: 700;
      line-height: 1.3;
      letter-spacing: -0.01em;
    }
    .cm-h1 {
      padding-top: 0.7em;
      font-size: 1.5em;
    }
    .cm-h2 {
      padding-top: 0.6em;
      font-size: 1.24em;
    }
    .cm-h3,
    .cm-h4,
    .cm-h5,
    .cm-h6 {
      padding-top: 0.5em;
      font-size: 1.06em;
    }
    .cm-line:first-child {
      padding-top: 0;
    }

    /* --- listes : la puce est dans la marge, le texte s'aligne --- */
    .cm-item {
      padding-left: calc(0.9rem + (var(--depth) + 1) * 1.5em);
    }
    .cm-marker {
      display: inline-block;
      box-sizing: border-box;
      width: 1.5em;
      margin-left: -1.5em;
      padding-right: 0.45em;
      color: var(--text-faint);
      text-align: center;
    }
    .cm-number {
      width: 2em;
      margin-left: -2em;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .cm-marker input {
      width: 1em;
      height: 1em;
      margin: 0;
      vertical-align: -0.12em;
      accent-color: var(--accent);
      cursor: pointer;
    }
    .cm-done {
      color: var(--text-faint);
      text-decoration: line-through;
      text-decoration-color: color-mix(in oklab, currentColor 45%, transparent);
    }

    .cm-quote {
      margin-left: 0.9rem;
      border-left: 3px solid var(--border);
      color: var(--text-soft);
      font-style: italic;
    }
    .cm-rule {
      display: inline-block;
      width: 100%;
      height: 1px;
      vertical-align: middle;
      background: var(--border);
    }

    /* --- code --- */
    .cm-codeline {
      margin: 0 0.9rem;
      background: var(--code-bg);
      font-family: var(--font-mono);
      font-size: 0.86em;
      line-height: 1.6;
      letter-spacing: 0;
      font-variant-ligatures: none;
    }
    /* Pas de marge verticale sur une ligne : CodeMirror ne la mesure pas. Une bordure transparente en tient lieu. */
    .cm-fence {
      height: 1.05rem;
      border-top: 0.35rem solid transparent;
      border-radius: var(--radius) var(--radius) 0 0 / calc(var(--radius) + 0.35rem) calc(var(--radius) + 0.35rem) 0 0;
      background-clip: padding-box;
      font-size: 0.4rem;
      line-height: 0.7rem;
    }
    .cm-fence-end {
      border-top: none;
      border-bottom: 0.35rem solid transparent;
      border-radius: 0 0 var(--radius) var(--radius) / 0 0 calc(var(--radius) + 0.35rem) calc(var(--radius) + 0.35rem);
    }

    /* --- dans la phrase --- */
    .cm-strong {
      font-weight: 700;
    }
    .cm-em {
      font-style: italic;
    }
    .cm-mark {
      padding: 0.05em 0;
      border-radius: 3px;
      background: linear-gradient(var(--mark-bg), var(--mark-bg)) 0 0 / 100% 100% no-repeat;
    }
    .cm-code {
      padding: 0.08em 0.3em;
      border-radius: 5px;
      background: var(--code-bg);
      font-family: var(--font-mono);
      font-size: 0.85em;
      font-variant-ligatures: none;
    }
    .cm-link,
    .cm-wiki,
    .cm-table a {
      color: var(--accent-text);
      text-decoration: underline;
      text-decoration-thickness: 1px;
      text-underline-offset: 0.18em;
    }
    .cm-wiki,
    .cm-table .md-wikilink {
      text-decoration-style: dotted;
    }
    .cm-tex {
      font-family: var(--font-mono);
      font-size: 0.86em;
      color: var(--text-soft);
    }

    /* --- cartes de révision --- */
    .cm-cloze {
      padding: 0.05em 0.15em;
      border-bottom: 2px solid var(--signal-line);
      border-radius: 3px 3px 0 0;
      background: linear-gradient(var(--mark-bg), var(--mark-bg)) 0 0 / 100% 100% no-repeat;
    }
    .cm-card {
      margin: 0 0.9rem;
      padding: 0.45rem 0.9rem 0.5rem;
      border-block: 0.3rem solid transparent;
      border-radius: var(--radius) / calc(var(--radius) + 0.3rem);
      background: var(--surface) padding-box;
      box-shadow: inset 0 0 0 1px var(--border);
    }
    .cm-question {
      font-weight: 600;
    }
    .cm-gap {
      display: block;
      margin: 0.35rem 0 0.1rem;
      line-height: 1.2;
    }
    .cm-gap-label {
      color: var(--text-faint);
      font-family: var(--font-ui);
      font-size: var(--t-xs);
      font-weight: 400;
      font-style: normal;
      letter-spacing: 0;
    }

    /* --- notes proposées après « [[ » --- */
    .cm-tooltip.cm-tooltip-autocomplete {
      z-index: 60;
      padding: 0.3rem;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--surface);
      box-shadow: var(--shadow-md);
    }
    .cm-tooltip.cm-tooltip-autocomplete > ul {
      min-width: 16rem;
      max-width: min(26rem, 90vw);
      max-height: 17rem;
      font-family: var(--font-ui);
      font-size: var(--t-sm);
      letter-spacing: 0;
    }
    .cm-tooltip.cm-tooltip-autocomplete > ul > li {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      height: 30px;
      padding: 0 0.5rem;
      border-radius: var(--radius-sm);
      color: var(--text);
    }
    .cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected] {
      background: var(--hover);
      color: var(--text);
    }
    .cm-completionLabel {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .cm-completionDetail {
      flex: 1;
      min-width: 4rem;
      margin: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--text-faint);
      font-style: normal;
      text-align: right;
    }

    /* --- images, formules, tableaux --- */
    .cm-image img {
      display: block;
      max-width: 100%;
      height: auto;
      margin: 0.5em auto;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      cursor: zoom-in;
    }
    .cm-missing {
      padding: 0.15em 0.5em;
      border: 1px dashed var(--border);
      border-radius: var(--radius-sm);
      color: var(--text-faint);
      font-size: 0.85em;
    }
    .cm-math {
      cursor: text;
    }
    .cm-math-block {
      padding: 0.4rem 0.9rem;
    }
    .cm-table {
      padding: 0.4rem 0.9rem;
      line-height: 1.5;
    }
    .cm-table-scroll {
      overflow-x: auto;
    }
    .cm-table table {
      border-collapse: collapse;
      font-size: 0.92em;
    }
    .cm-table th,
    .cm-table td {
      min-width: 5rem;
      padding: 0.35em 0.7em;
      border: 1px solid var(--border);
      outline: none;
      text-align: left;
      vertical-align: top;
      /* Un mot ne se coupe pas : le tableau défile s'il est trop large. */
      overflow-wrap: normal;
      word-break: normal;
      cursor: text;
    }
    .cm-table th {
      background: var(--code-bg);
      font-family: var(--font-ui);
      font-weight: 600;
    }
    .cm-table a {
      cursor: pointer;
    }
    .cm-table [data-row]:focus {
      box-shadow: inset 0 0 0 2px var(--accent);
    }
    .cm-table-tools {
      display: flex;
      gap: 2px;
      height: 0;
      overflow: hidden;
      font-family: var(--font-ui);
    }
    .cm-table:focus-within .cm-table-tools {
      height: auto;
      padding-top: 0.3rem;
    }
    .cm-table-tools button {
      height: 26px;
      padding: 0 0.55rem;
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--text-soft);
      font-size: var(--t-xs);
      cursor: pointer;
    }
    .cm-table-tools button:hover {
      background: var(--hover);
      color: var(--text);
    }
  }
</style>
