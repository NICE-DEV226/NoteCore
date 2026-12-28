<script lang="ts">
  /**
   * Paramètres : apparence, affichage de l'éditeur, révision et données.
   * Catégories à gauche, réglages à droite : la hauteur ne change pas quand on
   * passe de l'une à l'autre. Clavier et focus : utils/modal.ts.
   */
  import Icon from './Icon.svelte';
  import { theme, setThemePref } from '../stores/appTheme';
  import FontPicker from './FontPicker.svelte';
  import { modal } from '../utils/modal';
  import {
    ACCENT_SWATCHES,
    LIMITS,
    PRESETS,
    applyPreset,
    display,
    resetDisplay,
    setDisplayPref,
    type DisplayPrefs
  } from '../stores/display';
  import { settingsOpen } from '../stores/ui';
  import { chooseBackupToRestore, createBackup, exportAllNotes } from '../stores/workspace';
  import { api } from '../api/client';
  import { refreshReview } from '../stores/review';
  import { openGuide } from '../stores/guide';
  import { importOpen, shareDialog } from '../stores/ui';
  import { UPDATE_CHECK_SETTING, updateApplying, updateInfo, updateProgress, applyUpdate } from '../stores/update';

  const themes = [
    { value: 'light', icon: 'sun', label: 'Clair' },
    { value: 'dark', icon: 'moon', label: 'Sombre' },
    { value: 'system', icon: 'monitor', label: 'Système' }
  ] as const;
  type NumKey = keyof typeof LIMITS;

  const sliders: Array<{ key: NumKey; label: string; fmt: (v: number) => string }> = [
    { key: 'fontSize', label: 'Taille du texte', fmt: (v) => `${v} px` },
    { key: 'lineHeight', label: 'Interligne', fmt: (v) => v.toFixed(2) },
    { key: 'weight', label: 'Graisse', fmt: (v) => String(v) },
    { key: 'letterSpacing', label: 'Espacement des lettres', fmt: (v) => `${v > 0 ? '+' : ''}${v / 100} em` },
    { key: 'paragraphSpacing', label: 'Espace entre paragraphes', fmt: (v) => `${(v / 10).toFixed(1)} em` },
    { key: 'width', label: 'Largeur de la colonne', fmt: (v) => `${v} rem` },
    { key: 'titleSize', label: 'Taille du titre', fmt: (v) => `${(v / 10).toFixed(1)} rem` }
  ];

  const tabs = [
    { id: 'look', label: 'Apparence', icon: 'sliders' },
    { id: 'text', label: 'Texte', icon: 'type' },
    { id: 'review', label: 'Révision', icon: 'layers' },
    { id: 'data', label: 'Données', icon: 'database' },
    { id: 'keys', label: 'Aide', icon: 'command' }
  ] as const;
  let tab = $state<(typeof tabs)[number]['id']>('look');

  // --- révision : réglages enregistrés à chaque changement, bornés par le backend ---
  let newPerDay = $state(20);
  let retention = $state(90);
  let reviewMsg = $state('');
  // Notifications OS des révisions dues : réglage lu par le backend à
  // chaque passage ("0" = muet), absent = activé.
  let reviewNotify = $state(true);

  $effect(() => {
    if (tab !== 'review') return;
    void api.reviewSettings().then((s) => {
      newPerDay = s.newPerDay;
      retention = Math.round(s.retention * 100);
    });
    void api
      .getSettings()
      .then((all) => (reviewNotify = all['reviewNotifications'] !== '0'))
      .catch(() => undefined);
  });

  async function saveReviewNotify(on: boolean): Promise<void> {
    reviewNotify = on;
    try {
      await api.setSetting('reviewNotifications', on ? '1' : '0');
    } catch (err) {
      reviewNotify = !on;
      reviewMsg = err instanceof Error ? err.message : 'Réglage refusé.';
    }
  }

  // --- export Markdown : miroir unidirectionnel vers un dossier ---
  let exportDir = $state('');
  let exportMsg = $state('');

  $effect(() => {
    if (tab !== 'data') return;
    void api.markdownExportDir().then((d) => (exportDir = d)).catch(() => undefined);
  });

  async function pickExportDir(): Promise<void> {
    exportMsg = '';
    try {
      const dir = await api.chooseMarkdownExportDir();
      if (dir) exportDir = dir;
    } catch (err) {
      exportMsg = err instanceof Error ? err.message : 'Choix impossible.';
    }
  }

  // --- vérification de mise à jour (Internet requis, jamais bloquant) ---
  let updateMsg = $state('');
  let updateBusy = $state(false);

  let updateAuto = $state(true);

  $effect(() => {
    if (tab !== 'data') return;
    void api
      .getSettings()
      .then((all) => (updateAuto = all[UPDATE_CHECK_SETTING] !== '0'))
      .catch(() => undefined);
  });

  async function saveUpdateAuto(on: boolean): Promise<void> {
    updateAuto = on;
    try {
      await api.setSetting(UPDATE_CHECK_SETTING, on ? '1' : '0');
    } catch {
      updateAuto = !on;
      updateMsg = "Le réglage n'a pas pu être enregistré.";
    }
  }

  async function runUpdateCheck(): Promise<void> {
    updateBusy = true;
    updateMsg = '';
    try {
      const info = await api.checkForUpdate();
      updateInfo.set(info.available ? info : null);
      updateMsg = info.available
        ? `NoteCore ${info.latest} est disponible. Vous avez la version ${info.current}.`
        : `Vous avez la dernière version (${info.current}).`;
    } catch {
      updateMsg = 'Vérification impossible : pas de connexion ou service injoignable.';
    } finally {
      updateBusy = false;
    }
  }

  async function runUpdateInstall(): Promise<void> {
    updateMsg = '';
    const msg = await applyUpdate();
    if (msg) updateMsg = msg;
  }

  async function disableExportDir(): Promise<void> {
    exportMsg = '';
    try {
      await api.setMarkdownExportDir('');
      exportDir = '';
    } catch (err) {
      exportMsg = err instanceof Error ? err.message : 'Action impossible.';
    }
  }

  async function saveReview(): Promise<void> {
    reviewMsg = '';
    try {
      await api.setReviewSettings(newPerDay, retention / 100);
      void refreshReview();
    } catch (err) {
      reviewMsg = err instanceof Error ? err.message : 'Réglage refusé.';
    }
  }

  const radii = [
    { value: 'sharp', label: 'Anguleux' },
    { value: 'soft', label: 'Doux' },
    { value: 'round', label: 'Arrondi' }
  ] as const;

  const shortcuts: Array<[string, string]> = [
    ['Palette de commandes', 'Ctrl K'],
    ['Nouvelle note', 'Ctrl N'],
    ['Enregistrer maintenant', 'Ctrl S'],
    ['Mode concentration', 'Ctrl \\'],
    ['Paramètres', 'Ctrl ,'],
    ['Gras · Italique', 'Ctrl B · Ctrl I'],
    ['Carte de révision', 'Ctrl J'],
    ['Lien', 'Ctrl L'],
    ['Annuler · Rétablir', 'Ctrl Z · Ctrl Maj Z']
  ];

  function close(): void {
    settingsOpen.set(false);
  }

  /** Les actions de données ouvrent leurs propres dialogues système. */
  function run(action: () => Promise<void>): void {
    close();
    void action();
  }

  const behave = modal(close);

  /** Flèches dans la liste des catégories, comme dans tout jeu d'onglets. */
  function onTabKey(e: KeyboardEvent): void {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.id === tab);
    tab = tabs[(i + step + tabs.length) % tabs.length].id;
    document.getElementById(`tab-${tab}`)?.focus();
  }
</script>

{#snippet toggle(label: string, on: boolean, set: (v: boolean) => void)}
  <div class="row">
    <span class="label">{label}</span>
    <button class="switch" role="switch" aria-checked={on} aria-label={label} onclick={() => set(!on)}></button>
  </div>
{/snippet}

<div class="overlay" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dialog settings" role="dialog" aria-modal="true" aria-labelledby="settings-title" tabindex="-1" {@attach behave}>
    <nav>
      <h2 id="settings-title">Paramètres</h2>
      <div role="tablist" aria-label="Catégories" aria-orientation="vertical">
        {#each tabs as t (t.id)}
          <button
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="settings-panel"
            tabindex={tab === t.id ? 0 : -1}
            onkeydown={onTabKey}
            onclick={() => (tab = t.id)}
          >
            <Icon name={t.icon} size={16} />
            {t.label}
          </button>
        {/each}
      </div>
    </nav>

    <button class="icon-btn close" title="Fermer (Échap)" aria-label="Fermer les paramètres" onclick={close}>
      <Icon name="x" size={16} />
    </button>
    <div class="scroll" id="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {#if tab === 'look'}
        <section>
          <h3>Thème</h3>
          <div class="segmented" role="group" aria-label="Thème">
            {#each themes as t (t.value)}
              <button
                class:active={$theme.pref === t.value}
                aria-pressed={$theme.pref === t.value}
                onclick={() => setThemePref(t.value)}
              >
                <Icon name={t.icon} size={14} />
                {t.label}
              </button>
            {/each}
          </div>
        </section>

        <section>
          <h3>Couleur d'accent</h3>
          <div class="swatches" role="group" aria-label="Couleur d'accent">
            {#each ACCENT_SWATCHES as sw (sw.hue)}
              <button
                class="swatch"
                class:active={$display.accentHue === sw.hue}
                class:ink={sw.hue === null}
                style:--h={sw.hue}
                title={sw.label}
                aria-label={sw.label}
                aria-pressed={$display.accentHue === sw.hue}
                onclick={() => setDisplayPref('accentHue', sw.hue)}
              >
                {#if $display.accentHue === sw.hue}<Icon name="check" size={14} stroke={2.6} />{/if}
              </button>
            {/each}
          </div>
          <div class="slider hue">
            <label for="hue">Teinte personnalisée</label>
            <input
              id="hue"
              type="range"
              min={LIMITS.accentHue.min}
              max={LIMITS.accentHue.max}
              step={LIMITS.accentHue.step}
              value={$display.accentHue ?? 0}
              oninput={(e) => setDisplayPref('accentHue', Number(e.currentTarget.value))}
            />
            <output>{$display.accentHue === null ? 'Encre' : `${$display.accentHue}°`}</output>
          </div>
        </section>

        <section>
          <h3>Interface</h3>
          <FontPicker
            label="Police de l'interface"
            value={$display.uiFont}
            categories={['sans', 'serif', 'system']}
            onchange={(id) => setDisplayPref('uiFont', id)}
          />
          <div class="row">
            <span class="label">Densité des listes</span>
            <div class="segmented" role="group" aria-label="Densité">
              <button
                class:active={$display.density === 'comfortable'}
                aria-pressed={$display.density === 'comfortable'}
                onclick={() => setDisplayPref('density', 'comfortable')}>Aérée</button
              >
              <button
                class:active={$display.density === 'compact'}
                aria-pressed={$display.density === 'compact'}
                onclick={() => setDisplayPref('density', 'compact')}>Compacte</button
              >
            </div>
          </div>
          <div class="row">
            <span class="label">Forme des angles</span>
            <div class="segmented" role="group" aria-label="Forme des angles">
              {#each radii as r (r.value)}
                <button
                  class:active={$display.radius === r.value}
                  aria-pressed={$display.radius === r.value}
                  onclick={() => setDisplayPref('radius', r.value)}>{r.label}</button
                >
              {/each}
            </div>
          </div>
        </section>
      {:else if tab === 'text'}
        <section>
          <h3>Préréglages</h3>
          <div class="presets">
            {#each PRESETS as p (p.id)}
              <button class="option" onclick={() => applyPreset(p.prefs)}>
                <strong>{p.label}</strong>
                <small>{p.hint}</small>
              </button>
            {/each}
          </div>
        </section>

        <section>
          <h3>Aperçu</h3>
          <div class="sample" style:text-align={$display.align}>
            <h4>Les processus et l'ordonnancement</h4>
            <p>
              Un <strong>processus</strong> est un programme en cours d'exécution. Il a son propre
              espace mémoire, un état et un contexte : <code>fork()</code> en crée un nouveau.
            </p>
            <p>À revoir : la notion de <em>quantum</em> et le tourniquet (round-robin).</p>
          </div>
        </section>

        <section>
          <h3>Polices</h3>
          <FontPicker
            label="Texte des notes"
            value={$display.editorFont}
            onchange={(id) => setDisplayPref('editorFont', id)}
          />
          <FontPicker
            label="Titres"
            value={$display.headingFont}
            allowInterface
            onchange={(id) => setDisplayPref('headingFont', id)}
          />
          <FontPicker
            label="Code"
            value={$display.codeFont}
            categories={['mono', 'system']}
            onchange={(id) => setDisplayPref('codeFont', id)}
          />
        </section>

        <section>
          <h3>Mise en page du texte</h3>
          {#each sliders as sl (sl.key)}
            <div class="slider">
              <label for={`s-${sl.key}`}>{sl.label}</label>
              <input
                id={`s-${sl.key}`}
                type="range"
                min={LIMITS[sl.key].min}
                max={LIMITS[sl.key].max}
                step={LIMITS[sl.key].step}
                value={$display[sl.key as keyof DisplayPrefs] as number}
                oninput={(e) => setDisplayPref(sl.key, Number(e.currentTarget.value))}
              />
              <output>{sl.fmt($display[sl.key as keyof DisplayPrefs] as number)}</output>
            </div>
          {/each}
          <div class="row">
            <span class="label">Alignement</span>
            <div class="segmented" role="group" aria-label="Alignement du texte">
              <button
                class:active={$display.align === 'left'}
                aria-pressed={$display.align === 'left'}
                onclick={() => setDisplayPref('align', 'left')}>À gauche</button
              >
              <button
                class:active={$display.align === 'justify'}
                aria-pressed={$display.align === 'justify'}
                onclick={() => setDisplayPref('align', 'justify')}>Justifié</button
              >
            </div>
          </div>
          {@render toggle('Correcteur orthographique', $display.spellcheck, (v) => setDisplayPref('spellcheck', v))}
          {@render toggle('Formules LaTeX', $display.latex, (v) => setDisplayPref('latex', v))}
          <p class="hint">
            Les formules <code>$…$</code> et <code>$$…$$</code> s'affichent en notation
            mathématique dans l'aperçu.
          </p>
          <p class="hint">Ces réglages ne modifient jamais le contenu de vos notes.</p>
          <button class="btn" onclick={resetDisplay}>Rétablir les réglages d'origine</button>
        </section>
      {:else if tab === 'review'}
        <section>
          <h3>Rythme</h3>
          <div class="slider">
            <label for="newPerDay">Nouvelles cartes par jour</label>
            <input
              id="newPerDay"
              type="range"
              min="0"
              max="100"
              step="1"
              bind:value={newPerDay}
              onchange={() => void saveReview()}
            />
            <output>{newPerDay}</output>
          </div>
          <div class="slider">
            <label for="retention">Rétention visée</label>
            <input
              id="retention"
              type="range"
              min="70"
              max="99"
              step="1"
              bind:value={retention}
              onchange={() => void saveReview()}
            />
            <output>{retention} %</output>
          </div>
          <p class="hint">
            La rétention visée est la probabilité de se souvenir d'une carte au moment où elle revient.
            Plus elle est haute, plus les révisions sont fréquentes. 90 % est un bon équilibre.
          </p>
          {@render toggle('Notifications de révision', reviewNotify, (v) => void saveReviewNotify(v))}
          <p class="hint">
            Un rappel discret du système quand des cartes sont dues, au plus une fois par heure.
          </p>
          {#if reviewMsg}<p class="message error" role="alert">{reviewMsg}</p>{/if}
        </section>
        <section>
          <h3>Écrire une carte</h3>
          <dl class="syntax">
            <div>
              <dt>Cacher un mot</dt>
              <dd>Choisissez-le dans la note, puis « Carte » ou <kbd>Ctrl</kbd> <kbd>J</kbd>. Un clic sur le mot caché permet d'ajouter un indice.</dd>
            </div>
            <div>
              <dt>Question et réponse</dt>
              <dd>« Carte » sans rien choisir. Entrée ajoute la carte et passe à la suivante.</dd>
            </div>
          </dl>
          <p class="hint">
            Les cartes vivent dans vos notes : modifier le texte met la carte à jour sans perdre la
            progression. Planification : algorithme FSRS, entièrement local.
          </p>
        </section>
      {:else if tab === 'data'}
        <section>
          <h3>Vos notes</h3>
          <p class="hint">Tout reste sur cet ordinateur.</p>
          <div class="actions">
            <button class="action" onclick={() => { close(); shareDialog.set({ scope: 'all', id: '' }); }}>
              <Icon name="share" size={16} />
              <span><strong>Partager des notes sans connexion</strong><small>Fichier ou envoi direct sur le réseau local</small></span>
            </button>
            <button class="action" onclick={() => { close(); importOpen.set(true); }}>
              <Icon name="upload" size={16} />
              <span><strong>Importer des notes</strong><small>Paquet NoteCore, archive ou fichiers Markdown</small></span>
            </button>
            <button class="action" onclick={() => run(exportAllNotes)}>
              <Icon name="download" size={16} />
              <span><strong>Exporter les notes</strong><small>Archive Markdown lisible partout</small></span>
            </button>
            <button class="action" onclick={() => run(createBackup)}>
              <Icon name="archive" size={16} />
              <span><strong>Créer une sauvegarde</strong><small>Copie complète de vos notes et fichiers</small></span>
            </button>
            <button class="action" onclick={() => run(chooseBackupToRestore)}>
              <Icon name="upload" size={16} />
              <span><strong>Restaurer une sauvegarde</strong><small>Vérifiée, puis confirmée avant tout remplacement</small></span>
            </button>
          </div>
        </section>
        <section>
          <h3>Copie en Markdown</h3>
          <p class="hint">
            {#if exportDir}
              Copie active vers <code>{exportDir}</code> : un fichier .md par note, dans les
              mêmes dossiers. Ce que vous modifiez là-bas ne revient pas dans NoteCore.
            {:else}
              NoteCore peut tenir à jour un dossier de fichiers .md, lisibles partout.
            {/if}
          </p>
          <div class="actions">
            <button class="action" onclick={() => void pickExportDir()}>
              <Icon name="folder" size={16} />
              <span><strong>{exportDir ? 'Changer de dossier' : 'Choisir un dossier…'}</strong><small>Copie continue des notes en .md</small></span>
            </button>
            {#if exportDir}
              <button class="action" onclick={() => void disableExportDir()}>
                <Icon name="x" size={16} />
                <span><strong>Arrêter la copie</strong><small>Les fichiers déjà écrits restent en place</small></span>
              </button>
            {/if}
          </div>
          {#if exportMsg}<p class="message error" role="alert">{exportMsg}</p>{/if}
        </section>
        <section>
          <h3>Mise à jour</h3>
          <p class="hint">
            NoteCore fonctionne entièrement hors ligne. Au démarrage, il demande à GitHub
            le numéro de la dernière version : aucune note n'est envoyée. Le téléchargement
            et l'installation restent à votre main.
          </p>
          {@render toggle('Vérifier au démarrage', updateAuto, (v) => void saveUpdateAuto(v))}
          <div class="actions">
            <button class="action" disabled={updateBusy} onclick={() => void runUpdateCheck()}>
              <Icon name="download" size={16} />
              <span><strong>{updateBusy ? 'Vérification…' : 'Rechercher une mise à jour'}</strong><small>Compare avec la dernière version publiée</small></span>
            </button>
            {#if $updateInfo}
              <button class="action" disabled={$updateApplying} onclick={() => void runUpdateInstall()}>
                <Icon name="upload" size={16} />
                <span><strong>{$updateApplying ? `Installation… ${$updateProgress ?? '…'} %` : `Installer la version ${$updateInfo.latest}`}</strong><small>Télécharge, vérifie et installe</small></span>
              </button>
            {/if}
          </div>
          {#if updateMsg}<p class="message" role="status">{updateMsg}</p>{/if}
        </section>
      {:else}
        <section>
          <h3>Guide</h3>
          <p class="hint">Cinq écrans pour découvrir l'essentiel, avec une note d'exemple à essayer.</p>
          <button class="btn" onclick={() => { close(); openGuide(); }}>Ouvrir le guide</button>
        </section>
        <section>
          <h3>Raccourcis</h3>
          <dl class="keys">
            {#each shortcuts as [label, keys] (label)}
              <div>
                <dt>{label}</dt>
                <dd>
                  {#each keys.split(' ') as k, i (i)}
                    {#if k === '·'}<span class="dot">·</span>{:else}<kbd>{k}</kbd>{/if}
                  {/each}
                </dd>
              </div>
            {/each}
          </dl>
        </section>
      {/if}
    </div>
  </div>
</div>

<style>
  .settings {
    --dialog-w: 52rem;
    position: relative;
    flex-direction: row;
    height: min(42rem, calc(100vh - 3rem));
    overflow: hidden;
  }
  nav {
    flex-shrink: 0;
    width: 12rem;
    padding: 1.1rem 0.6rem;
    border-right: 1px solid var(--border);
    background: var(--panel);
  }
  h2 {
    margin: 0 0 1rem;
    padding: 0 0.6rem;
    font-family: var(--font-heading);
    font-size: 1.25rem;
    font-weight: 650;
    letter-spacing: -0.015em;
  }
  [role='tablist'] {
    display: grid;
    gap: 2px;
  }
  [role='tab'] {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    height: 34px;
    padding: 0 0.6rem;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  [role='tab']:hover {
    background: var(--hover);
    color: var(--text);
  }
  [role='tab'][aria-selected='true'] {
    background: var(--hover);
    color: var(--text);
    font-weight: 600;
  }
  .close {
    position: absolute;
    top: 0.8rem;
    right: 0.8rem;
    z-index: 1;
  }
  .scroll {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding: 1.3rem 1.8rem 1.8rem;
  }
  section + section {
    margin-top: 1.9rem;
  }
  .hint {
    margin-bottom: 0.7rem;
  }
  .message {
    margin-top: 0.7rem;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 42px;
  }

  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-bottom: 0.7rem;
  }
  .swatch {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: 2px solid transparent;
    border-radius: var(--radius-sm);
    background: oklch(0.51 0.2 var(--h));
    color: white;
    cursor: pointer;
  }
  .swatch.ink {
    background: oklch(0.27 0.03 250);
  }
  .swatch.active {
    border-color: var(--surface);
    box-shadow: 0 0 0 2px var(--text);
  }

  .slider {
    display: grid;
    grid-template-columns: 12.5rem 1fr 4rem;
    align-items: center;
    gap: 0.8rem;
    min-height: 34px;
  }
  .slider output {
    color: var(--text-soft);
    font-size: var(--t-sm);
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  input[type='range'] {
    width: 100%;
    accent-color: var(--accent);
    cursor: pointer;
  }
  /* Ici le dégradé est l'échelle elle-même : la teinte choisie sous le curseur. */
  .slider.hue input {
    height: 6px;
    border-radius: 999px;
    background: linear-gradient(
      90deg,
      oklch(0.7 0.18 0),
      oklch(0.7 0.18 60),
      oklch(0.7 0.18 120),
      oklch(0.7 0.18 180),
      oklch(0.7 0.18 240),
      oklch(0.7 0.18 300),
      oklch(0.7 0.18 360)
    );
    appearance: none;
  }
  .slider.hue input::-webkit-slider-thumb {
    width: 16px;
    height: 16px;
    border: 2px solid white;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
    appearance: none;
  }

  .presets {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.5rem;
  }

  /* Aperçu : reprend exactement les variables appliquées à l'éditeur. */
  .sample {
    padding: 1rem 1.2rem;
    border-radius: var(--radius);
    background: var(--panel);
    font-family: var(--editor-font);
    font-size: var(--editor-font-size);
    font-weight: var(--editor-weight);
    line-height: var(--editor-line-height);
    letter-spacing: var(--editor-spacing);
  }
  .sample h4 {
    margin: 0 0 0.4em;
    font-family: var(--font-heading);
    font-size: 1.25em;
    letter-spacing: -0.01em;
  }
  .sample p {
    margin: var(--editor-para) 0;
  }

  .syntax {
    display: grid;
    gap: 0.6rem;
    margin: 0 0 0.8rem;
  }
  .syntax > div {
    display: grid;
    grid-template-columns: 10rem 1fr;
    gap: 0.8rem;
    align-items: baseline;
  }
  .syntax dt {
    font-weight: 600;
  }
  .syntax dd {
    margin: 0;
    color: var(--text-soft);
    line-height: 1.45;
  }
  .keys {
    margin: 0;
  }
  .keys > div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 32px;
  }
  .keys dd {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    margin: 0;
  }
  .dot {
    color: var(--text-faint);
  }

  @media (max-width: 760px) {
    nav {
      width: 9.5rem;
    }
    .presets {
      grid-template-columns: repeat(2, 1fr);
    }
    .slider {
      grid-template-columns: 9rem 1fr 3.5rem;
    }
  }
</style>
