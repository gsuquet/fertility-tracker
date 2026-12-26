import { For, Match, Show, Switch, createSignal } from 'solid-js';
import { SAVE_KEY_LABELS, SHORTCUT_IDS, SHORTCUT_LABELS } from '../../domain/keyboardShortcuts';
import { disableBadge, enableBadge, needsNotificationPermission } from '../../pwa/appBadge';
import { promptInstall } from '../../pwa/installPrompt';
import { applyUpdate, checkForUpdate } from '../../pwa/registerServiceWorker';
import type { UpdateCheckResult } from '../../pwa/registerServiceWorker';
import { downloadBackupFile } from '../../utils/exportUtils';
import { useApp } from '../app/context';
import { setShortcutsOn, shortcutsOn, useBadgeOn, useUpdateReady } from '../state/device';
import type { InstallMode } from '../../pwa/installPrompt';
import { Toggle } from './rows';

/** Install opens the prompt of the browser, or the steps of Safari on iOS. */
export function useInstall() {
  const { nav } = useApp();
  return (mode: InstallMode) => {
    if (mode === 'prompt') void promptInstall();
    else nav.openSettings('install');
  };
}

/** The steps to install the app on iOS, whose installed app does not share the Safari storage. */
export function InstallPage() {
  const { i18n, data } = useApp();
  const t = () => i18n.dict().settings.install;
  const [done, setDone] = createSignal(false);
  return (
    <>
      <p class="card settings-disclaimer">{t().note}</p>
      <ol class="card settings-steps">
        <li>
          <span>{t().stepBackup}</span>
          <button
            type="button"
            class="button-primary"
            onClick={() => {
              downloadBackupFile(data.exportDataJson());
              data.markBackedUp();
              setDone(true);
            }}
          >
            {t().backupButton}
          </button>
          <Show when={done()}>
            <span role="status">{t().backupDone}</span>
          </Show>
        </li>
        <li>{t().stepShare}</li>
        <li>{t().stepAdd}</li>
        <li>{t().stepRestore}</li>
      </ol>
    </>
  );
}

export function ShortcutsPage() {
  const { i18n } = useApp();
  const t = () => i18n.dict().settings.shortcuts;
  return (
    <>
      <div class="card settings-panel">
        <Toggle
          label={t().enable}
          hint={t().enableHint}
          checked={shortcutsOn()}
          onChange={on => setShortcutsOn(on)}
        />
      </div>
      <table class="card settings-table">
        <thead>
          <tr>
            <th scope="col">{t().key}</th>
            <th scope="col">{t().action}</th>
          </tr>
        </thead>
        <tbody>
          <For each={SHORTCUT_IDS}>
            {id => (
              <tr>
                <td>
                  <kbd>{SHORTCUT_LABELS[id]}</kbd>
                </td>
                <td>{t().actions[id]}</td>
              </tr>
            )}
          </For>
          <tr>
            <td>
              <For each={SAVE_KEY_LABELS}>{label => <kbd>{label}</kbd>}</For>
            </td>
            <td>{t().save}</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

/** The switch of the dot on the app icon. */
export function BadgeToggle() {
  const { i18n } = useApp();
  const t = () => i18n.dict().settings.badge;
  const on = useBadgeOn();
  const [denied, setDenied] = createSignal(false);
  let asking = false;
  const change = async (next: boolean) => {
    setDenied(false);
    if (!next) {
      disableBadge();
      return;
    }
    // While the system asks, a second tap does not ask again
    if (asking) return;
    asking = true;
    setDenied((await enableBadge()) === 'denied');
    asking = false;
  };
  return (
    <>
      <div class="card settings-panel">
        <Toggle
          label={t().label}
          hint={t().hint}
          checked={on()}
          onChange={next => void change(next)}
        />
      </div>
      <Show when={denied()}>
        <p class="settings-error" role="alert">
          {t().denied}
        </p>
      </Show>
      <Show when={needsNotificationPermission()}>
        <p class="settings-note">{t().applePermission}</p>
      </Show>
    </>
  );
}

export const UPDATE_STATES = [
  'idle',
  'checking',
  'latest',
  'failed',
  'unavailable',
  'ready',
  'unsaved',
] as const;
export type UpdateState = (typeof UPDATE_STATES)[number];

/** The update part of the card in About, in one of its states. */
export function UpdateStatus(props: {
  state: UpdateState;
  onCheck: () => void;
  onReload: () => void;
  onBackUp: () => void;
}) {
  const { i18n } = useApp();
  const t = () => i18n.dict().settings.update;
  const ready = () => props.state === 'ready' || props.state === 'unsaved';
  return (
    <div class={['about-update', { 'about-update-ready': ready() }]}>
      <Switch>
        <Match when={props.state === 'unsaved'}>
          <span role="status">{t().unsaved}</span>
          <button type="button" class="button-primary" onClick={() => props.onBackUp()}>
            {i18n.dict().notices.backUpNow}
          </button>
        </Match>
        <Match when={props.state === 'ready'}>
          <span role="status">{t().ready}</span>
          <button type="button" class="button-primary" onClick={() => props.onReload()}>
            {t().reload}
          </button>
        </Match>
        <Match when={!ready()}>
          <button
            type="button"
            class="button-secondary"
            disabled={props.state === 'checking'}
            onClick={() => props.onCheck()}
          >
            {props.state === 'checking' ? t().checking : t().check}
          </button>
          <span role="status">
            {{ latest: t().latest, failed: t().failed, unavailable: t().unavailable }[
              props.state as 'latest'
            ] ?? ''}
          </span>
        </Match>
      </Switch>
    </div>
  );
}

/** Check for updates in About: it only asks the browser for a new version. */
export function UpdateCheck() {
  const { data } = useApp();
  const ready = useUpdateReady();
  const [backedUp, setBackedUp] = createSignal(false);
  const [result, setResult] = createSignal<UpdateCheckResult | 'checking' | 'idle'>('idle');
  const state = (): UpdateState => {
    // After a failed save, a reload loses the changes: a backup comes first
    if (ready()) return data.saveFailed() && !backedUp() ? 'unsaved' : 'ready';
    return result();
  };
  const check = async () => {
    setResult('checking');
    setResult(await checkForUpdate());
  };
  const backUp = () => {
    downloadBackupFile(data.exportDataJson());
    data.markBackedUp();
    setBackedUp(true);
  };
  return (
    <UpdateStatus
      state={state()}
      onCheck={() => void check()}
      onReload={() => void applyUpdate()}
      onBackUp={backUp}
    />
  );
}
