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
  import { readLangChoice, tr, type LangChoice } from '../i18n.ts';
  import { setLanguage } from '../stores/language';

  const themes = [
    { value: 'light', icon: 'sun', label: tr('Light') },
    { value: 'dark', icon: 'moon', label: tr('Dark') },
    { value: 'system', icon: 'monitor', label: tr('System') }
  ] as const;
  type NumKey = keyof typeof LIMITS;

  const sliders: Array<{ key: NumKey; label: string; fmt: (v: number) => string }> = [
    { key: 'fontSize', label: tr('Text size'), fmt: (v) => `${v} px` },
    { key: 'lineHeight', label: tr('Line spacing'), fmt: (v) => v.toFixed(2) },
    { key: 'weight', label: tr('Weight'), fmt: (v) => String(v) },
    { key: 'letterSpacing', label: tr('Letter spacing'), fmt: (v) => `${v > 0 ? '+' : ''}${v / 100} em` },
    { key: 'paragraphSpacing', label: tr('Space between paragraphs'), fmt: (v) => `${(v / 10).toFixed(1)} em` },
    { key: 'width', label: tr('Column width'), fmt: (v) => `${v} rem` },
    { key: 'titleSize', label: tr('Title size'), fmt: (v) => `${(v / 10).toFixed(1)} rem` }
  ];

  const languages: Array<{ value: LangChoice; label: string }> = [
    { value: 'system', label: tr('System') },
    { value: 'en', label: 'English' },
    { value: 'fr', label: 'Français' }
  ];
  const language = readLangChoice();
  let languageMsg = $state('');

  async function changeLanguage(choice: LangChoice): Promise<void> {
    if (choice === language) return;
    try {
      await setLanguage(choice);
    } catch (err) {
      languageMsg = err instanceof Error ? err.message : tr('The setting could not be saved.');
    }
  }

  const tabs = [
    { id: 'look', label: tr('Appearance'), icon: 'sliders' },
    { id: 'text', label: tr('Text'), icon: 'type' },
    { id: 'review', label: tr('Reviews'), icon: 'layers' },
    { id: 'data', label: tr('Data'), icon: 'database' },
    { id: 'keys', label: tr('Help'), icon: 'command' }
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
      reviewMsg = err instanceof Error ? err.message : tr('This setting was refused.');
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
      exportMsg = err instanceof Error ? err.message : tr('This choice is not possible.');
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
      updateMsg = tr('The setting could not be saved.');
    }
  }

  async function runUpdateCheck(): Promise<void> {
    updateBusy = true;
    updateMsg = '';
    try {
      const info = await api.checkForUpdate();
      updateInfo.set(info.available ? info : null);
      updateMsg = info.available
        ? tr('NoteCore {latest} is available. You have version {current}.', { latest: info.latest, current: info.current })
        : tr('You have the latest version ({current}).', { current: info.current });
    } catch {
      updateMsg = tr('Could not check: no connection, or the service is unreachable.');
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
      exportMsg = err instanceof Error ? err.message : tr('This action is not possible.');
    }
  }

  async function saveReview(): Promise<void> {
    reviewMsg = '';
    try {
      await api.setReviewSettings(newPerDay, retention / 100);
      void refreshReview();
    } catch (err) {
      reviewMsg = err instanceof Error ? err.message : tr('This setting was refused.');
    }
  }

  const radii = [
    { value: 'sharp', label: tr('Sharp') },
    { value: 'soft', label: tr('Soft') },
    { value: 'round', label: tr('Round') }
  ] as const;

  const shortcuts: Array<[string, string]> = [
    [tr('Command palette'), 'Ctrl K'],
    [tr('New note'), 'Ctrl N'],
    [tr('Save now'), 'Ctrl S'],
    [tr('Focus mode'), 'Ctrl \\'],
    [tr('Settings'), 'Ctrl ,'],
    [tr('Bold · Italic'), 'Ctrl B · Ctrl I'],
    [tr('Review card'), 'Ctrl J'],
    [tr('Link'), 'Ctrl L'],
    [tr('Undo · Redo'), tr('Ctrl Z · Ctrl Shift Z')]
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
      <h2 id="settings-title">{tr('Settings')}</h2>
      <div role="tablist" aria-label={tr('Categories')} aria-orientation="vertical">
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

    <button class="icon-btn close" title={tr('Close (Esc)')} aria-label={tr('Close the settings')} onclick={close}>
      <Icon name="x" size={16} />
    </button>
    <div class="scroll" id="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {#if tab === 'look'}
        <section>
          <h3>{tr('Theme')}</h3>
          <div class="segmented" role="group" aria-label={tr('Theme')}>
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
          <h3>{tr('Language')}</h3>
          <div class="segmented" role="group" aria-label={tr('Language')}>
            {#each languages as l (l.value)}
              <button
                class:active={language === l.value}
                aria-pressed={language === l.value}
                onclick={() => void changeLanguage(l.value)}
              >
                {l.label}
              </button>
            {/each}
          </div>
          {#if languageMsg}<p class="message error" role="alert">{languageMsg}</p>{/if}
        </section>

        <section>
          <h3>{tr('Accent color')}</h3>
          <div class="swatches" role="group" aria-label={tr('Accent color')}>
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
            <label for="hue">{tr('Custom hue')}</label>
            <input
              id="hue"
              type="range"
              min={LIMITS.accentHue.min}
              max={LIMITS.accentHue.max}
              step={LIMITS.accentHue.step}
              value={$display.accentHue ?? 0}
              oninput={(e) => setDisplayPref('accentHue', Number(e.currentTarget.value))}
            />
            <output>{$display.accentHue === null ? tr('Ink') : `${$display.accentHue}°`}</output>
          </div>
        </section>

        <section>
          <h3>{tr('Interface')}</h3>
          <FontPicker
            label={tr('Interface font')}
            value={$display.uiFont}
            categories={['sans', 'serif', 'system']}
            onchange={(id) => setDisplayPref('uiFont', id)}
          />
          <div class="row">
            <span class="label">{tr('List density')}</span>
            <div class="segmented" role="group" aria-label={tr('Density')}>
              <button
                class:active={$display.density === 'comfortable'}
                aria-pressed={$display.density === 'comfortable'}
                onclick={() => setDisplayPref('density', 'comfortable')}>{tr('Comfortable')}</button
              >
              <button
                class:active={$display.density === 'compact'}
                aria-pressed={$display.density === 'compact'}
                onclick={() => setDisplayPref('density', 'compact')}>{tr('Compact')}</button
              >
            </div>
          </div>
          <div class="row">
            <span class="label">{tr('Corners')}</span>
            <div class="segmented" role="group" aria-label={tr('Corners')}>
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
          <h3>{tr('Presets')}</h3>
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
          <h3>{tr('Preview')}</h3>
          <div class="sample" style:text-align={$display.align}>
            <h4>{tr('Processes and scheduling')}</h4>
            <p>
              {tr('A')} <strong>{tr('process')}</strong> {tr('is a running program. It has its own memory space, a state and a context:')} <code>fork()</code> {tr('creates a new one.')}
            </p>
            <p>{tr('To review: the notion of')} <em>quantum</em> {tr('and round-robin scheduling.')}</p>
          </div>
        </section>

        <section>
          <h3>{tr('Fonts')}</h3>
          <FontPicker
            label={tr('Note text')}
            value={$display.editorFont}
            onchange={(id) => setDisplayPref('editorFont', id)}
          />
          <FontPicker
            label={tr('Headings')}
            value={$display.headingFont}
            allowInterface
            onchange={(id) => setDisplayPref('headingFont', id)}
          />
          <FontPicker
            label={tr('Code')}
            value={$display.codeFont}
            categories={['mono', 'system']}
            onchange={(id) => setDisplayPref('codeFont', id)}
          />
        </section>

        <section>
          <h3>{tr('Text layout')}</h3>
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
            <span class="label">{tr('Alignment')}</span>
            <div class="segmented" role="group" aria-label={tr('Text alignment')}>
              <button
                class:active={$display.align === 'left'}
                aria-pressed={$display.align === 'left'}
                onclick={() => setDisplayPref('align', 'left')}>{tr('Left')}</button
              >
              <button
                class:active={$display.align === 'justify'}
                aria-pressed={$display.align === 'justify'}
                onclick={() => setDisplayPref('align', 'justify')}>{tr('Justified')}</button
              >
            </div>
          </div>
          {@render toggle(tr('Spell checker'), $display.spellcheck, (v) => setDisplayPref('spellcheck', v))}
          {@render toggle(tr('LaTeX formulas'), $display.latex, (v) => setDisplayPref('latex', v))}
          <p class="hint">
            {tr('Formulas such as')} <code>$…$</code> {tr('and')} <code>$$…$$</code> {tr('are shown in mathematical notation.')}
          </p>
          <p class="hint">{tr('These settings never change the content of your notes.')}</p>
          <button class="btn" onclick={resetDisplay}>{tr('Restore the original settings')}</button>
        </section>
      {:else if tab === 'review'}
        <section>
          <h3>{tr('Pace')}</h3>
          <div class="slider">
            <label for="newPerDay">{tr('New cards per day')}</label>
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
            <label for="retention">{tr('Target retention')}</label>
            <input
              id="retention"
              type="range"
              min="70"
              max="99"
              step="1"
              bind:value={retention}
              onchange={() => void saveReview()}
            />
            <output>{tr('{n}%', { n: retention })}</output>
          </div>
          <p class="hint">
            {tr('Target retention is the chance of remembering a card when it comes back. The higher it is, the more often you review. 90% is a good balance.')}
          </p>
          {@render toggle(tr('Review notifications'), reviewNotify, (v) => void saveReviewNotify(v))}
          <p class="hint">
            {tr('A discreet system reminder when cards are due, once an hour at most.')}
          </p>
          {#if reviewMsg}<p class="message error" role="alert">{reviewMsg}</p>{/if}
        </section>
        <section>
          <h3>{tr('Write a card')}</h3>
          <dl class="syntax">
            <div>
              <dt>{tr('Hide a word')}</dt>
              <dd>{tr('Select it in the note, then “Card” or')} <kbd>Ctrl</kbd> <kbd>J</kbd>{tr('. Click the hidden word to add a hint.')}</dd>
            </div>
            <div>
              <dt>{tr('Question and answer')}</dt>
              <dd>{tr('“Card” with nothing selected. Enter adds the card and moves to the next one.')}</dd>
            </div>
          </dl>
          <p class="hint">
            {tr('Cards live in your notes: editing the text updates the card without losing your progress. Scheduling: the FSRS algorithm, entirely on this computer.')}
          </p>
        </section>
      {:else if tab === 'data'}
        <section>
          <h3>{tr('Your notes')}</h3>
          <p class="hint">{tr('Everything stays on this computer.')}</p>
          <div class="actions">
            <button class="action" onclick={() => { close(); shareDialog.set({ scope: 'all', id: '' }); }}>
              <Icon name="share" size={16} />
              <span><strong>{tr('Share notes offline')}</strong><small>{tr('A file, or directly over the local network')}</small></span>
            </button>
            <button class="action" onclick={() => { close(); importOpen.set(true); }}>
              <Icon name="upload" size={16} />
              <span><strong>{tr('Import notes')}</strong><small>{tr('NoteCore package, archive or Markdown files')}</small></span>
            </button>
            <button class="action" onclick={() => run(exportAllNotes)}>
              <Icon name="download" size={16} />
              <span><strong>{tr('Export notes')}</strong><small>{tr('Markdown archive, readable anywhere')}</small></span>
            </button>
            <button class="action" onclick={() => run(createBackup)}>
              <Icon name="archive" size={16} />
              <span><strong>{tr('Create a backup')}</strong><small>{tr('Full copy of your notes and files')}</small></span>
            </button>
            <button class="action" onclick={() => run(chooseBackupToRestore)}>
              <Icon name="upload" size={16} />
              <span><strong>{tr('Restore a backup')}</strong><small>{tr('Checked, then confirmed before anything is replaced')}</small></span>
            </button>
          </div>
        </section>
        <section>
          <h3>{tr('Markdown copy')}</h3>
          <p class="hint">
            {#if exportDir}
              {tr('Copying to')} <code>{exportDir}</code> {tr(': one .md file per note, in the same folders. What you change there does not come back to NoteCore.')}
            {:else}
              {tr('NoteCore can keep a folder of .md files up to date, readable anywhere.')}
            {/if}
          </p>
          <div class="actions">
            <button class="action" onclick={() => void pickExportDir()}>
              <Icon name="folder" size={16} />
              <span><strong>{exportDir ? tr('Change folder') : tr('Choose a folder…')}</strong><small>{tr('Continuous copy of your notes as .md')}</small></span>
            </button>
            {#if exportDir}
              <button class="action" onclick={() => void disableExportDir()}>
                <Icon name="x" size={16} />
                <span><strong>{tr('Stop the copy')}</strong><small>{tr('Files already written stay in place')}</small></span>
              </button>
            {/if}
          </div>
          {#if exportMsg}<p class="message error" role="alert">{exportMsg}</p>{/if}
        </section>
        <section>
          <h3>{tr('Update')}</h3>
          <p class="hint">
            {tr('NoteCore works entirely offline. At startup, it asks GitHub for the latest version number: no note is sent. Downloading and installing remain your decision.')}
          </p>
          {@render toggle(tr('Check at startup'), updateAuto, (v) => void saveUpdateAuto(v))}
          <div class="actions">
            <button class="action" disabled={updateBusy} onclick={() => void runUpdateCheck()}>
              <Icon name="download" size={16} />
              <span><strong>{updateBusy ? tr('Checking…') : tr('Check for updates')}</strong><small>{tr('Compares with the latest published version')}</small></span>
            </button>
            {#if $updateInfo}
              <button class="action" disabled={$updateApplying} onclick={() => void runUpdateInstall()}>
                <Icon name="upload" size={16} />
                <span><strong>{$updateApplying ? tr('Installing… {n}%', { n: $updateProgress ?? '…' }) : tr('Install version {version}', { version: $updateInfo.latest })}</strong><small>{tr('Downloads, verifies and installs')}</small></span>
              </button>
            {/if}
          </div>
          {#if updateMsg}<p class="message" role="status">{updateMsg}</p>{/if}
        </section>
      {:else}
        <section>
          <h3>{tr('Guide')}</h3>
          <p class="hint">{tr('Five screens covering the essentials, with a sample note to try.')}</p>
          <button class="btn" onclick={() => { close(); openGuide(); }}>{tr('Open the guide')}</button>
        </section>
        <section>
          <h3>{tr('Shortcuts')}</h3>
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
