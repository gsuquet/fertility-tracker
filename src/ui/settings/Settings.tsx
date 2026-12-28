import type { JSX } from '@solidjs/web';
import { Show, createSignal } from 'solid-js';
import { getTodayStr } from '../../utils/dateUtils';
import { eraseDevice } from '../../utils/eraseDevice';
import { useApp } from '../app/context';
import { Confirm } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { AboutPage, LanguagePage, ThemePage } from './appPages';
import { BackupPage } from './backupPage';
import { InstallPage, ShortcutsPage, useInstall } from './devicePages';
import { RemindersPage } from './remindersPage';
import { useBadgeOn, useHapticsOn, useInstallMode } from '../state/device';
import { isHapticsSupported, setHapticsEnabled } from '../../utils/haptics';
import { ExportPage } from './exportPage';
import { LockPage } from './lockPage';
import { RestorePage } from './restorePage';
import { DevicesPage, PartnerPage } from '../sync/SyncPage';
import { ScopeDialog } from './scopeDialog';
import { Group, Row, Toggle, useAgo } from './rows';
import { useLayer } from '../state/history';
import type { SettingsPage } from '../state/nav';
import './settings.css';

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
    return data.backupDue(null) ? 'due' : 'safe';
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

function Home() {
  const { i18n, data, nav, theme, backups, lock, sharedChart, sightings } = useApp();
  const t = () => i18n.dict().settings;
  const [asking, setAsking] = createSignal<'delete' | 'deleteShared' | 'erase' | null>(null);
  const open = (page: SettingsPage) => () => nav.openSettings(page);
  const installMode = useInstallMode();
  const install = useInstall();
  const badge = useBadgeOn();
  const vibrations = useHapticsOn();
  const removeAll = () => {
    const restoreDays = data.clearAllData();
    const restoreSightings = sightings.clear();
    backups.clear();
    setAsking(null);
    nav.showToast(t().deleted, () => {
      restoreDays();
      restoreSightings();
    });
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
        <Row
          icon="bell"
          label={t().pages.reminders}
          value={badge() ? t().reminders.badgeOn : undefined}
          onClick={open('reminders')}
        />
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
          danger
          onOk={() => void confirmDelete()}
          onCancel={() => setAsking(null)}
        />
      </Show>
      <Show when={asking() === 'deleteShared'}>
        <ScopeDialog
          title={t().deleteAllTitle}
          body={i18n.format(t().deleteAllBody, { n: data.observations().length })}
          texts={t().deleteScope}
          onOk={removeAll}
          onCancel={() => setAsking(null)}
        />
      </Show>
      <Show when={asking() === 'erase'}>
        <Confirm
          title={t().eraseTitle}
          body={t().eraseBody}
          ok={t().eraseOk}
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

const PAGES: Record<SettingsPage, (props: object) => JSX.Element> = {
  home: Home,
  backup: BackupPage,
  restore: RestorePage,
  export: ExportPage,
  devices: DevicesPage,
  partner: PartnerPage,
  language: LanguagePage,
  theme: ThemePage,
  reminders: RemindersPage,
  install: InstallPage,
  shortcuts: ShortcutsPage,
  about: AboutPage,
  lock: LockPage,
};

/** The settings, as a page that replaces the tab, with a page for each group of choices. */
export function Settings(props: { page: SettingsPage }) {
  const page = () => {
    const Page = PAGES[props.page];
    return <Page />;
  };
  const { nav } = useApp();
  // Back goes from a page of the settings to their home, then out of the settings
  useLayer(() => nav.closeSettings());
  return (
    <div class="settings">
      <Show when={props.page !== 'home'}>
        <Layer close={() => nav.openSettings()} />
      </Show>
      {page()}
    </div>
  );
}
