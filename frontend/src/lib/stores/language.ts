/**
 * Interface language, kept with the other settings. The page cache gives the
 * right language on the first render; the database is the reference and wins
 * when they differ. The active language is also written there for the backend,
 * whose messages and system dialogs follow it.
 */

import { api } from '../api/client';
import { lang, readLangChoice, tr, writeLangChoice, type LangChoice } from '../i18n.ts';
import { flushSave } from './workspace';

const CHOICE_KEY = 'language';
const ACTIVE_KEY = 'language.active';

/** Returns true when the page is about to reload in the stored language. */
export async function loadLanguage(): Promise<boolean> {
  try {
    const settings = await api.getSettings();
    const stored = settings[CHOICE_KEY];
    if ((stored === 'en' || stored === 'fr' || stored === 'system') && stored !== readLangChoice()) {
      writeLangChoice(stored);
      // A cache that refuses to be written would reload forever.
      if (readLangChoice() === stored) {
        location.reload();
        return true;
      }
    }
    if (settings[ACTIVE_KEY] !== lang) await api.setSetting(ACTIVE_KEY, lang);
  } catch (err) {
    console.warn('Could not load the language setting:', err);
  }
  return false;
}

/** Stores the choice, then reloads the page: every text is read again. */
export async function setLanguage(choice: LangChoice): Promise<void> {
  if (!(await flushSave())) throw new Error(tr('Some changes are not saved yet.'));
  await api.setSetting(CHOICE_KEY, choice);
  writeLangChoice(choice);
  location.reload();
}
