/**
 * Interface language. English is the source: `tr('New note')` returns the text
 * as written, or its entry in fr.ts when the interface is in French.
 *
 * The language is read once, when the page loads. Changing it reloads the page
 * (see stores/language.ts), so a text never needs to be reactive.
 */

import { FR } from './fr.ts';

export type Lang = 'en' | 'fr';
export type LangChoice = Lang | 'system';

const CACHE_KEY = 'notecore.language';

/** What the user picked, or `system` to follow the computer. */
export function readLangChoice(): LangChoice {
  if (typeof document === 'undefined') return 'en'; // tests run without a page
  try {
    const saved = localStorage.getItem(CACHE_KEY);
    return saved === 'en' || saved === 'fr' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function writeLangChoice(choice: LangChoice): void {
  try {
    localStorage.setItem(CACHE_KEY, choice);
  } catch {
    /* storage unavailable: the setting in the database still holds */
  }
}

/** The first language of the computer that the interface speaks, else English. */
export function resolveLang(choice: LangChoice, preferred: readonly string[]): Lang {
  if (choice !== 'system') return choice;
  for (const tag of preferred) {
    const base = tag.slice(0, 2).toLowerCase();
    if (base === 'fr' || base === 'en') return base;
  }
  return 'en';
}

const preferred = typeof document === 'undefined' ? [] : navigator.languages;

export const lang: Lang = resolveLang(readLangChoice(), preferred);

/** For dates and numbers: the computer's own English (or French) when it has one. */
export const locale: string = preferred.find((l) => l.toLowerCase().startsWith(lang)) ?? (lang === 'fr' ? 'fr-FR' : 'en-US');

type Values = Record<string, string | number>;

const fill = (text: string, values?: Values): string =>
  values ? text.replace(/\{(\w+)\}/g, (hole, name: string) => (name in values ? String(values[name]) : hole)) : text;

export function tr(text: string, values?: Values): string {
  return fill(lang === 'fr' ? (FR[text] ?? text) : text, values);
}

/** A counted text: `{n}` is the count. French says « 0 note », English “0 notes”. */
export function trn(n: number, one: string, many: string, values?: Values): string {
  return tr((lang === 'fr' ? n < 2 : n === 1) ? one : many, { n, ...values });
}
