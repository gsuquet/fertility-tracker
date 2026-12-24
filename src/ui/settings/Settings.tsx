import { Match, Show, Switch, createSignal } from 'solid-js';
import { isBackupDue } from '../../domain/backupReminder';
import { getTodayStr } from '../../utils/dateUtils';
import { signInAgain } from '../../utils/signIn';
import { eraseDevice } from '../../utils/eraseDevice';
import { useApp } from '../app/context';
import { Confirm, Dialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { AboutPage, LanguagePage, ThemePage } from './appPages';
import { BackupPage } from './backupPage';
import { BadgePage, InstallPage, ShortcutsPage, useInstall } from './devicePages';
import { isBadgeSupported } from '../../pwa/appBadge';
import { useHapticsOn, useInstallMode } from '../state/device';
import { isHapticsSupported, setHapticsEnabled } from '../../utils/haptics';
import { ExportPage } from './exportPage';
import { LockPage } from './lockPage';
import { RestorePage } from './restorePage';
import { DevicesPage, PartnerPage } from '../sync/SyncPage';
import { Group, Row, Toggle, useAgo } from './rows';
import { useLayer } from '../state/history';
import type { DeleteRefusal } from '../state/sharedChart';
import './settings.css';

export type SettingsPage =
  | 'home'
  | 'backup'
  | 'restore'
  | 'export'
  | 'devices'
  | 'partner'
  | 'language'
  | 'theme'
  | 'badge'
  | 'install'
  | 'shortcuts'
  | 'about'
  | 'lock';

function Status() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().settings.status;
  const ago = useAgo();
  const lastCopy = () =>
    [data.lastBackupDate(), data.lastSyncDate()]
      .filter((d): d is string => d !== null)
      .sort()
      .at(-1) ?? null;
  const state = () => {
    if (!data.observations().length) return 'empty';
    if (!lastCopy()) return 'never';
    const due = isBackupDue(
      {
        lastBackupDate: data.lastBackupDate(),
        lastSyncDate: data.lastSyncDate(),
        reminderStart: data.backupReminderStart(),
        snoozedUntil: null,
      },
      data.observations(),
      getTodayStr()
    );
    return due ? 'due' : 'safe';
  };
  const ok = () => state() === 'safe' || state() === 'empty';
  const sub = () => {
    const when = ago(lastCopy() ?? getTodayStr());
    switch (state()) {
      case 'empty':
        return t().emptySub;
      case 'never':
        return t().neverSub;
      case 'due':
        return i18n.format(t().dueSub, { when });
      default:
        return lastCopy() === data.lastSyncDate() && lastCopy() !== data.lastBackupDate()
          ? i18n.format(t().synced, { when })
          : i18n.format(t().backedUp, { when });
    }
  };
  return (
    <div class={['card', 'settings-status', { 'settings-status-warn': !ok() }]}>
      <span class="settings-status-icon" aria-hidden="true">
        <Icon name={ok() ? 'check' : 'warn'} size={22} stroke={2.2} />
      </span>
      <span class="settings-status-text">
        <strong>
          {
            {
              empty: t().empty,
              never: t().never,
              due: t().due,
              safe: t().safe,
            }[state()]
          }
        </strong>
        <span>{sub()}</span>
      </span>
      <Show when={!ok()}>
        <button type="button" class="button-primary" onClick={() => nav.openSettings('backup')}>
          {t().action}
        </button>
      </Show>
    </div>
  );
}

/** Delete all data on a synced device: on this device only, which leaves the sync, or on all. */
function DeleteShared(props: { onDelete: () => void; onCancel: () => void }) {
  const { i18n, data, sharedChart } = useApp();
  const t = () => i18n.dict().settings;
  const [working, setWorking] = createSignal(false);
  const [refusal, setRefusal] = createSignal<DeleteRefusal | null>(null);
  const cancel = () => {
    if (!working()) props.onCancel();
  };
  const run = async (prepare: () => Promise<DeleteRefusal | null>) => {
    if (working()) return;
    setWorking(true);
    setRefusal(null);
    const refused = await prepare();
    setWorking(false);
    if (refused) setRefusal(refused);
    else props.onDelete();
  };
  const reason = (refused: DeleteRefusal) => {
    const s = i18n.dict().sync;
    if ('unsent' in refused) return t().deleteUnsent;
    return 'held' in refused ? s.held[refused.held] : s[refused.failure];
  };
  const signIn = () => {
    const refused = refusal();
    return refused !== null && 'failure' in refused && refused.failure === 'signIn';
  };
  // The buttons stay enabled for the browser while an action runs, so that the focus stays
  return (
    <Dialog
      labelledBy="delete-shared"
      describedBy="delete-shared-body"
      onClose={cancel}
      class="confirm"
      role="alertdialog"
    >
      <h2 id="delete-shared">{t().deleteAllTitle}</h2>
      <div id="delete-shared-body">
        <p>{i18n.format(t().deleteAllBody, { n: data.observations().length })}</p>
        <p>{t().deleteThisNote}</p>
        <p>{t().deleteEveryNote}</p>
      </div>
      <Show when={refusal()}>
        {refused => (
          <p class="settings-delete-refused" role="alert">
            {`${t().deleteRefused} ${reason(refused())}`}
          </p>
        )}
      </Show>
      <div class="confirm-actions settings-delete-actions">
        <Show when={signIn()}>
          <button type="button" class="button-secondary" onClick={() => signInAgain()}>
            {i18n.dict().sync.reload}
          </button>
        </Show>
        <button
          type="button"
          class="button-danger"
          aria-disabled={working() ? 'true' : 'false'}
          onClick={() => void run(sharedChart.leave)}
        >
          {working() ? i18n.dict().sync.working : t().deleteThis}
        </button>
        <button
          type="button"
          class="button-danger"
          aria-disabled={working() ? 'true' : 'false'}
          onClick={() => void run(sharedChart.prepareDelete)}
        >
          {t().deleteEvery}
        </button>
        <button
          // The dialog opens with the focus on the safe button
          ref={el => el.setAttribute('autofocus', '')}
          type="button"
          class="button-secondary"
          aria-disabled={working() ? 'true' : 'false'}
          onClick={cancel}
        >
          {i18n.dict().app.cancel}
        </button>
      </div>
    </Dialog>
  );
}

function Home() {
  const { i18n, data, nav, theme, backups, lock, sharedChart } = useApp();
  const t = () => i18n.dict().settings;
  const [asking, setAsking] = createSignal<'delete' | 'deleteShared' | 'erase' | null>(null);
  const open = (page: SettingsPage) => () => nav.openSettings(page);
  const installMode = useInstallMode();
  const install = useInstall();
  const vibrations = useHapticsOn();
  const removeAll = () => {
    const before = data.observations();
    data.clearAllData();
    backups.clear();
    setAsking(null);
    nav.showToast(t().deleted, () => data.restore(before));
  };
  const askDelete = async () =>
    setAsking((await sharedChart.isShared()) ? 'deleteShared' : 'delete');
  let confirming = false;
  const confirmDelete = async () => {
    // After a second tap, Undo would bring back the empty chart
    if (confirming) return;
    confirming = true;
    // Another tab can turn on the sync while the question shows
    if (await sharedChart.isShared()) setAsking('deleteShared');
    else removeAll();
    confirming = false;
  };
  const erase = async () => {
    setAsking(null);
    await eraseDevice();
    // The app starts again as on a new device
    window.location.reload();
  };
  return (
    <>
      <Status />
      <Group title={t().groups.data}>
        <Row icon="down" label={t().pages.backup} onClick={open('backup')} />
        <Row icon="up" label={t().pages.restore} onClick={open('restore')} />
        <Row icon="print" label={t().pages.export} onClick={open('export')} />
        <Row
          icon="lock"
          label={t().pages.lock}
          value={lock.record() ? t().lockOn : t().lockOff}
          onClick={open('lock')}
        />
      </Group>
      <Group title={t().groups.sync} note={t().groups.syncNote}>
        <Row icon="phone" label={t().pages.devices} onClick={open('devices')} />
        <Row icon="heart" label={t().pages.partner} onClick={open('partner')} />
      </Group>
      <Group title={t().groups.app}>
        <Row
          icon="globe"
          label={t().pages.language}
          value={t().languages[i18n.language()]}
          onClick={open('language')}
        />
        <Row
          icon="moon"
          label={t().pages.theme}
          value={t().themes[theme.choice()]}
          onClick={open('theme')}
        />
        <Show when={isBadgeSupported()}>
          <Row icon="bell" label={t().pages.badge} onClick={open('badge')} />
        </Show>
        <Row icon="keyboard" label={t().pages.shortcuts} onClick={open('shortcuts')} />
        <Show when={isHapticsSupported()}>
          <Toggle
            label={t().vibration}
            hint={t().vibrationHint}
            checked={vibrations()}
            onChange={on => setHapticsEnabled(on)}
          />
        </Show>
        <Show when={installMode()}>
          {mode => (
            <Row
              icon="install"
              label={t().pages.install}
              hint={t().install.hint}
              onClick={() => install(mode())}
            />
          )}
        </Show>
      </Group>
      <Group title={t().groups.help}>
        <Row icon="book" label={t().guide} onClick={() => nav.openGuide('all')} />
        <Row icon="info" label={t().about} onClick={open('about')} />
      </Group>
      <Show when={data.observations().length}>
        <button type="button" class="settings-danger" onClick={() => void askDelete()}>
          {t().deleteAll}
        </button>
      </Show>
      <button type="button" class="settings-danger" onClick={() => setAsking('erase')}>
        {t().erase}
      </button>
      <p class="settings-note">{t().medical}</p>
      <Show when={asking() === 'delete'}>
        <Confirm
          title={t().deleteAllTitle}
          body={i18n.format(t().deleteAllBody, { n: data.observations().length })}
          ok={t().deleteAllOk}
          cancel={i18n.dict().app.cancel}
          danger
          onOk={() => void confirmDelete()}
          onCancel={() => setAsking(null)}
        />
      </Show>
      <Show when={asking() === 'deleteShared'}>
        <DeleteShared onDelete={removeAll} onCancel={() => setAsking(null)} />
      </Show>
      <Show when={asking() === 'erase'}>
        <Confirm
          title={t().eraseTitle}
          body={t().eraseBody}
          ok={t().eraseOk}
          cancel={i18n.dict().app.cancel}
          danger
          onOk={() => void erase()}
          onCancel={() => setAsking(null)}
        />
      </Show>
    </>
  );
}

function Layer(props: { close: () => void }) {
  useLayer(() => props.close());
  return null;
}

/** The settings, as a page that replaces the tab, with a page for each group of choices. */
export function Settings(props: { page: string }) {
  const { nav } = useApp();
  // Back goes from a page of the settings to their home, then out of the settings
  useLayer(() => nav.closeSettings());
  return (
    <div class="settings">
      <Show when={props.page !== 'home'}>
        <Layer close={() => nav.openSettings()} />
      </Show>
      <Switch fallback={<Home />}>
        <Match when={props.page === 'backup'}>
          <BackupPage />
        </Match>
        <Match when={props.page === 'restore'}>
          <RestorePage />
        </Match>
        <Match when={props.page === 'export'}>
          <ExportPage />
        </Match>
        <Match when={props.page === 'devices'}>
          <DevicesPage />
        </Match>
        <Match when={props.page === 'partner'}>
          <PartnerPage />
        </Match>
        <Match when={props.page === 'language'}>
          <LanguagePage />
        </Match>
        <Match when={props.page === 'theme'}>
          <ThemePage />
        </Match>
        <Match when={props.page === 'badge'}>
          <BadgePage />
        </Match>
        <Match when={props.page === 'install'}>
          <InstallPage />
        </Match>
        <Match when={props.page === 'shortcuts'}>
          <ShortcutsPage />
        </Match>
        <Match when={props.page === 'about'}>
          <AboutPage />
        </Match>
        <Match when={props.page === 'lock'}>
          <LockPage />
        </Match>
      </Switch>
    </div>
  );
}
