import { renderMarkdown, renderMarkdownMath, type FormulaEngine } from './markdown';

/** One side of a card, as HTML: the hidden word becomes a blank, the rest is rendered Markdown. */
export function cardHtml(md: string, katex: FormulaEngine | null): string {
  // A card is a sentence: neither the bullet nor the checkbox of its line in the note.
  const text = md.includes('\n')
    ? md.replace(/^(\s*[-*+]\s+)\[[ xX]\]\s+/gm, '$1')
    : md.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '');
  return (katex ? renderMarkdownMath(text, katex) : renderMarkdown(text)).replace(
    /\[…\]/g,
    '<span class="blank">&nbsp;&nbsp;&nbsp;&nbsp;</span>'
  );
}
