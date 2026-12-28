/**
 * Vérification et installation de mise à jour : un appel réseau à la
 * sortie du dernier release GitHub, déclenché une fois par lancement
 * (désactivable) et à la demande dans Paramètres. Hors ligne ou API muette → rien ne
 * s'affiche : l'app reste 100 % fonctionnelle sans Internet.
 *
 * « Mettre à jour » enchaîne signature → téléchargement → SHA256 →
 * installation adaptée au mode d'installation → redémarrage quand
 * c'est possible. La progression du téléchargement arrive par événement
 * Wails ; en mode mock/navigateur, elle reste à zéro.
 */
import { get } from 'svelte/store';
import { writable } from 'svelte/store';
import { api } from '../api/client';
import type { UpdateInfo } from '../api/types';
import { flushSave } from './workspace';
import { tr } from '../i18n.ts';

export const updateInfo = writable<UpdateInfo | null>(null);
export const updateDismissed = writable(false);
/** 0-100 pendant le téléchargement, null hors installation. */
export const updateProgress = writable<number | null>(null);
export const updateApplying = writable(false);

/** Réglage « 0 » : pas de vérification au démarrage. Absent : activée. */
export const UPDATE_CHECK_SETTING = 'updateCheck';

let checking = false;

/** Vérification au démarrage, sauf si l'utilisateur l'a désactivée. */
export async function checkAtStartup(): Promise<void> {
  try {
    if ((await api.getSettings())[UPDATE_CHECK_SETTING] === '0') return;
  } catch {
    return; // Réglage illisible : ne pas passer outre un refus possible.
  }
  await checkForUpdate();
}

export async function checkForUpdate(): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    const info = await api.checkForUpdate();
    updateInfo.set(info.available ? info : null);
  } catch {
    // Pas de réseau, délai dépassé, API indisponible : silence.
  } finally {
    checking = false;
  }
}

/**
 * Lance l'installation complète. Retourne le message à afficher, ou
 * null si l'opération est déjà en cours. Quand le backend doit
 * redémarrer l'application, il le fait de lui-même : le message
 * retourné n'est jamais vu.
 */
export async function applyUpdate(): Promise<string | null> {
  if (get(updateApplying)) return null;
  // L'installation ferme l'application : rien ne doit rester à écrire.
  if (!(await flushSave())) {
    return tr('Update cancelled: some changes could not be saved.');
  }
  updateApplying.set(true);
  updateProgress.set(0);
  const stop = api.onUpdateProgress((pct) => updateProgress.set(pct));
  try {
    const res = await api.applyUpdate();
    return res.message || tr('Update installed.');
  } catch (err) {
    // Wails rejette avec une chaîne : elle dit quoi faire (signature absente…).
    return err instanceof Error ? err.message : typeof err === 'string' && err ? err : tr('The update could not be installed.');
  } finally {
    stop();
    updateApplying.set(false);
    updateProgress.set(null);
  }
}
