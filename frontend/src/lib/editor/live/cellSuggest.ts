/**
 * La liste de `[[` dans une case de tableau. Une case est un champ à part, que
 * l'éditeur ne voit pas : elle a sa propre liste, de même aspect que l'autre.
 */
import type { EditorView } from '@codemirror/view';
import { fillLink, linkIn, offers, type Choice } from './suggest.ts';
import { services } from './widgets.ts';

export interface CellList {
  /** À appeler après chaque frappe dans une case. */
  update(cell: HTMLElement): void;
  /** Vrai si la touche a servi à la liste. */
  key(e: KeyboardEvent): boolean;
  close(): void;
}

/** Nombre de caractères avant le curseur. */
function caretIn(cell: HTMLElement): number {
  const selection = document.getSelection();
  if (!selection?.isCollapsed || !selection.rangeCount || !cell.contains(selection.anchorNode)) return -1;
  const range = selection.getRangeAt(0).cloneRange();
  range.setStart(cell, 0);
  return range.toString().length;
}

export function cellList(view: EditorView, write: (cell: HTMLElement) => void): CellList {
  let list: HTMLElement | null = null;
  let cell: HTMLElement | null = null;
  let shown: Choice[] = [];
  let at = 0;

  const close = (): void => {
    if (!list) return;
    list.remove();
    list = null;
    cell?.removeAttribute('aria-activedescendant');
    window.removeEventListener('scroll', place, true);
    window.removeEventListener('resize', close);
  };

  /** Sous le « [[ », ou au-dessus s'il n'y a pas la place. */
  function place(): void {
    if (!list || !cell?.isConnected) return close();
    const link = linkIn(cell.textContent ?? '', caretIn(cell));
    const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    let before = 0;
    let node = text.nextNode();
    while (node && link && before + (node.textContent ?? '').length < link.from) {
      before += (node.textContent ?? '').length;
      node = text.nextNode();
    }
    if (!link || !node) return close();
    const range = document.createRange();
    range.setStart(node, Math.max(0, link.from - before - 1));
    range.setEnd(node, link.from - before);
    const mark = range.getBoundingClientRect();
    const { width, height } = list.getBoundingClientRect();
    const fits = mark.bottom + height + 8 <= window.innerHeight || mark.top < height;
    list.style.left = `${Math.max(8, Math.min(mark.right, window.innerWidth - width - 8))}px`;
    list.style.top = `${fits ? mark.bottom + 2 : mark.top - height - 2}px`;
  }

  const select = (i: number): void => {
    at = (i + shown.length) % shown.length;
    list?.querySelectorAll('li').forEach((li, n) => {
      if (n !== at) return li.removeAttribute('aria-selected');
      li.setAttribute('aria-selected', 'true');
      li.scrollIntoView({ block: 'nearest' });
      cell?.setAttribute('aria-activedescendant', li.id);
    });
  };

  const pick = (i: number): void => {
    const into = cell;
    close();
    const text = into?.textContent ?? '';
    const edit = into && fillLink(text, caretIn(into), shown[i].title);
    if (!into || !edit) return;
    into.textContent = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
    document.getSelection()?.collapse(into.firstChild, edit.caret);
    write(into);
  };

  const open = (): void => {
    close();
    list = document.createElement('div');
    list.className = 'cm-tooltip cm-tooltip-autocomplete';
    list.style.position = 'fixed';
    const ul = document.createElement('ul');
    ul.setAttribute('role', 'listbox');
    shown.forEach(({ title, place: where }, i) => {
      const li = document.createElement('li');
      li.id = `cell-note-${i}`;
      li.setAttribute('role', 'option');
      const label = document.createElement('span');
      label.className = 'cm-completionLabel';
      label.textContent = title;
      const detail = document.createElement('span');
      detail.className = 'cm-completionDetail';
      detail.textContent = where;
      li.append(label, detail);
      li.addEventListener('click', () => pick(i));
      ul.append(li);
    });
    // La case garde le focus : c'est elle qui reçoit le titre.
    list.addEventListener('mousedown', (e) => e.preventDefault());
    list.append(ul);
    view.dom.append(list);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', close);
    select(0);
    place();
  };

  return {
    close,
    update(target) {
      cell = target;
      const link = linkIn(cell.textContent ?? '', caretIn(cell));
      shown = link ? offers(view.state.facet(services).suggest, link.query) : [];
      if (shown.length) open();
      else close();
    },
    key(e) {
      if (!list) return false;
      if (e.key === 'ArrowDown') select(at + 1);
      else if (e.key === 'ArrowUp') select(at - 1);
      else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) pick(at);
      else if (e.key === 'Escape') close();
      else {
        // Le curseur part ailleurs : la liste ne dit plus rien d'utile.
        if (e.ctrlKey || e.metaKey || ['Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) close();
        return false;
      }
      return true;
    }
  };
}
