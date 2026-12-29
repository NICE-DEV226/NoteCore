/**
 * Un tableau se remplit comme un tableau : chaque case est un champ. Seule la
 * ligne modifiée est réécrite dans la note ; les autres restent telles quelles.
 */
import { Transaction } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import { renderText } from '../markdown.ts';
import { cellList, type CellList } from './cellSuggest.ts';
import { blocksField, settled } from './core.ts';
import { addColumn, addRow, dropColumn, dropRow, lineOfRow, readTable, writeRow, writeTable, type Table } from './table.ts';
import { services } from './widgets.ts';
import { tr } from '../../i18n.ts';

interface Place {
  row: number;
  col: number;
}
/** Case à reprendre quand le tableau change de forme et se redessine. */
const waiting = new WeakMap<EditorView, Place>();
/** Liste de notes de chaque tableau affiché. */
const lists = new WeakMap<HTMLElement, CellList>();

const cellAt = (dom: HTMLElement, p: Place): HTMLElement | null => dom.querySelector(`[data-row="${p.row}"][data-col="${p.col}"]`);

function focusCell(dom: HTMLElement, p: Place, atEnd = true): void {
  const cell = cellAt(dom, p);
  if (!cell) return;
  cell.focus();
  const range = document.createRange();
  range.selectNodeContents(cell);
  range.collapse(!atEnd);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

const flat = (cell: HTMLElement): string => (cell.textContent ?? '').replace(/\s*\n\s*/g, ' ').trim();

function paint(cell: HTMLElement, raw: string): void {
  cell.dataset.raw = raw;
  if (document.activeElement === cell) {
    if (flat(cell) !== raw) cell.textContent = raw;
  } else cell.innerHTML = renderText(raw);
}

export class TableWidget extends WidgetType {
  readonly source: string;
  readonly table: Table;
  constructor(source: string) {
    super();
    this.source = source;
    this.table = readTable(source.split('\n'));
  }
  eq(o: TableWidget): boolean {
    return o.source === this.source;
  }

  updateDOM(dom: HTMLElement): boolean {
    const { rows, align } = this.table;
    if (dom.dataset.shape !== `${rows.length}x${align.join()}`) return false;
    rows.forEach((cells, row) => cells.forEach((raw, col) => {
      const cell = cellAt(dom, { row, col });
      if (cell && cell.dataset.raw !== raw) paint(cell, raw);
    }));
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const { rows, align } = this.table;
    const dom = document.createElement('div');
    dom.className = 'cm-table';
    dom.dataset.shape = `${rows.length}x${align.join()}`;
    const table = document.createElement('table');
    rows.forEach((cells, row) => {
      const line = document.createElement('tr');
      cells.forEach((raw, col) => {
        const cell = document.createElement(row === 0 ? 'th' : 'td');
        cell.contentEditable = 'plaintext-only';
        cell.dataset.row = String(row);
        cell.dataset.col = String(col);
        cell.spellcheck = view.contentDOM.spellcheck;
        cell.setAttribute('aria-label', row === 0 ? tr('Column {n} heading', { n: col + 1 }) : tr('Row {row}, column {column}', { row, column: col + 1 }));
        const side = align[col];
        if (side.endsWith(':')) cell.style.textAlign = side.startsWith(':') ? 'center' : 'right';
        paint(cell, raw);
        line.append(cell);
      });
      table.append(line);
    });

    const scroll = document.createElement('div');
    scroll.className = 'cm-table-scroll';
    scroll.append(table);
    dom.append(scroll, this.tools(view, dom));
    this.listen(view, dom);

    const place = waiting.get(view);
    if (place) {
      waiting.delete(view);
      requestAnimationFrame(() => focusCell(dom, place));
    }
    return dom;
  }

  destroy(dom: HTMLElement): void {
    lists.get(dom)?.close();
  }

  ignoreEvent(): boolean {
    return true;
  }

  /** Lignes du tableau dans la note, telles qu'elles sont maintenant. */
  private range(view: EditorView, dom: HTMLElement): { first: number; last: number } {
    const n = view.state.doc.lineAt(view.posAtDOM(dom)).number;
    const b = view.state.field(blocksField)[n - 1];
    return { first: b.start + 1, last: b.end + 1 };
  }

  private replace(view: EditorView, dom: HTMLElement, next: Table | null, place: Place): void {
    const { first, last } = this.range(view, dom);
    const from = view.state.doc.line(first).from;
    if (next) waiting.set(view, place);
    view.dispatch({
      changes: { from, to: view.state.doc.line(last).to, insert: next ? writeTable(next) : '' },
      ...(next ? {} : { selection: { anchor: from } }),
      annotations: [settled.of(true), Transaction.userEvent.of('input.format')]
    });
    if (!next) view.focus();
  }

  private now(view: EditorView, dom: HTMLElement): Table {
    const { first, last } = this.range(view, dom);
    return readTable(view.state.sliceDoc(view.state.doc.line(first).from, view.state.doc.line(last).to).split('\n'));
  }

  private tools(view: EditorView, dom: HTMLElement): HTMLElement {
    const bar = document.createElement('div');
    bar.className = 'cm-table-tools';
    bar.contentEditable = 'false';
    const add = (label: string, act: (t: Table, p: Place) => [Table | null, Place]): void => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      // La case garde le focus : c'est elle qui dit où agir.
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        const cell = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-row]');
        const t = this.now(view, dom);
        const p = cell && dom.contains(cell) ? placeOf(cell) : { row: t.rows.length - 1, col: t.align.length - 1 };
        const [next, place] = act(t, p);
        this.replace(view, dom, next, place);
      });
      bar.append(b);
    };
    add(tr('+ Row'), (t, p) => [addRow(t, p.row), { row: p.row + 1, col: 0 }]);
    add(tr('+ Column'), (t, p) => [addColumn(t, p.col), { row: 0, col: p.col + 1 }]);
    add(tr('Delete the row'), (t, p) => [dropRow(t, p.row), { ...p, row: Math.max(0, p.row - 1) }]);
    add(tr('Delete the column'), (t, p) => [dropColumn(t, p.col), { ...p, col: Math.max(0, p.col - 1) }]);
    return bar;
  }

  /** Réécrit dans la note la ligne de la case modifiée. */
  private write(view: EditorView, dom: HTMLElement, cell: HTMLElement, event: string): void {
    const { row, col } = placeOf(cell);
    const table = this.now(view, dom);
    const raw = flat(cell);
    if (!table.rows[row] || table.rows[row][col] === raw) return;
    cell.dataset.raw = raw;
    const cells = table.rows[row].map((c, i) => (i === col ? raw : c));
    const line = view.state.doc.line(this.range(view, dom).first + lineOfRow(row));
    view.dispatch({
      changes: { from: line.from, to: line.to, insert: writeRow(cells) },
      annotations: [settled.of(true), Transaction.userEvent.of(event)]
    });
  }

  private listen(view: EditorView, dom: HTMLElement): void {
    const cellOf = (e: Event): HTMLElement | null => (e.target as HTMLElement).closest('[data-row]');
    const list = cellList(view, (cell) => this.write(view, dom, cell, 'input.complete'));
    lists.set(dom, list);

    // Un lien s'ouvre d'un clic ; la case se modifie en cliquant à côté.
    const linkOf = (e: Event): HTMLAnchorElement | null => (e.target as HTMLElement).closest('a');
    dom.addEventListener('mousedown', (e) => {
      list.close();
      if (linkOf(e)) e.preventDefault();
    });
    dom.addEventListener('click', (e) => {
      const title = linkOf(e)?.dataset.wikilink;
      if (title) view.state.facet(services).note(title);
    });
    dom.addEventListener('focusin', (e) => {
      const cell = cellOf(e);
      if (cell && cell.innerHTML !== cell.dataset.raw) cell.textContent = cell.dataset.raw ?? '';
    });
    dom.addEventListener('focusout', (e) => {
      list.close();
      const cell = cellOf(e);
      // Le focus n'a pas encore quitté la case : on attend pour la redessiner.
      if (cell) queueMicrotask(() => paint(cell, cell.dataset.raw ?? ''));
    });
    dom.addEventListener('input', (e) => {
      const cell = cellOf(e);
      if (!cell) return;
      this.write(view, dom, cell, 'input.type');
      list.update(cell);
    });
    dom.addEventListener('keydown', (e) => {
      const cell = cellOf(e);
      if (!cell || e.isComposing) return;
      if (list.key(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const { row, col } = placeOf(cell);
      const table = this.now(view, dom);
      const width = table.align.length;
      const height = table.rows.length;
      const leave = (down: boolean): void => {
        const { first, last } = this.range(view, dom);
        const doc = view.state.doc;
        view.focus();
        if (down && last === doc.lines) {
          view.dispatch({ changes: { from: doc.length, insert: '\n' }, selection: { anchor: doc.length + 1 }, annotations: settled.of(true) });
        } else if (down || first > 1) {
          view.dispatch({ selection: { anchor: down ? doc.line(last + 1).from : doc.line(first - 1).to }, scrollIntoView: true });
        }
      };
      const key = e.key;
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (mod && key.toLowerCase() === 'a') {
        // Laissé au navigateur, « tout sélectionner » sort de la case.
        document.getSelection()?.selectAllChildren(cell);
      } else if (mod && (key.toLowerCase() === 'z' || key.toLowerCase() === 'y')) {
        const { undo, redo } = view.state.facet(services);
        const old = cell.dataset.raw ?? '';
        waiting.set(view, { row, col });
        if (key.toLowerCase() === 'y' || e.shiftKey) redo();
        else undo();
        // Le texte revient, et le curseur là où il a changé, sans quitter la case.
        requestAnimationFrame(() => {
          if (!dom.isConnected) return;
          waiting.delete(view);
          const raw = cell.dataset.raw ?? '';
          if (raw === old && document.activeElement === cell) return;
          focusCell(dom, { row, col });
          let same = 0;
          while (same < Math.min(old.length, raw.length) && old.at(-1 - same) === raw.at(-1 - same)) same++;
          if (cell.firstChild) document.getSelection()?.collapse(cell.firstChild, raw.length - same);
        });
      } else if (key === 'Tab') {
        const at = row * width + col + (e.shiftKey ? -1 : 1);
        if (at < 0) leave(false);
        else if (at >= width * height) this.replace(view, dom, addRow(table, row), { row: row + 1, col: 0 });
        else focusCell(dom, { row: Math.floor(at / width), col: at % width });
      } else if (key === 'Enter' || key === 'ArrowDown') {
        if (row + 1 < height) focusCell(dom, { row: row + 1, col });
        else leave(true);
      } else if (key === 'ArrowUp') {
        if (row > 0) focusCell(dom, { row: row - 1, col });
        else leave(false);
      } else if (key === 'Escape') leave(true);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
  }
}

const placeOf = (cell: HTMLElement): Place => ({ row: Number(cell.dataset.row), col: Number(cell.dataset.col) });

/** Entre au clavier dans le tableau qui commence à la position `from`. */
export function enterTable(view: EditorView, from: number, last: boolean): boolean {
  for (const dom of view.dom.querySelectorAll<HTMLElement>('.cm-table')) {
    if (view.posAtDOM(dom) !== from) continue;
    const rows = dom.querySelectorAll('tr').length;
    focusCell(dom, { row: last ? rows - 1 : 0, col: 0 });
    return true;
  }
  return false;
}
