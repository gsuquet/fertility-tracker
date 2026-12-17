import type { JSX } from '@solidjs/web';
import { Show, createSignal } from 'solid-js';
import { BACKUP_REMINDER_DAYS, isBackupDue } from '../../domain/backupReminder';
import { applyUpdate } from '../../pwa/registerServiceWorker';
import { getTodayStr } from '../../utils/dateUtils';
import { downloadBackupFile } from '../../utils/exportUtils';
import { Confirm } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { useUpdateReady, useInstallMode } from '../state/device';
import { useInstall } from '../settings/devicePages';
import { readStorage, writeStorage } from '../../utils/storage';
import { STORAGE_INSTALL_BANNER_CLOSED_KEY } from '../../utils/storageKeys';
import { useApp } from './context';

function Notice(props: { role: 'alert' | 'note' | 'status'; text: string; children: JSX.Element }) {
  return (
    <div class="card notice" role={props.role}>
      <p>{props.text}</p>
      <div class="notice-actions">{props.children}</div>
    </div>
  );
}

function downloadRecovery(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `fertility-tracker-data-recovery-${getTodayStr()}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

function Recovery(props: { text: string }) {
  const { i18n, data } = useApp();
  const t = () => i18n.dict().notices;
  const [asking, setAsking] = createSignal(false);
  const message = () => {
    if (data.droppedCount === 0) return data.recoveryKept ? t().recovery : t().recoveryNoCopy;
    const entry = data.recoveryKept ? t().recoveryPartial : t().recoveryPartialNoCopy;
    return i18n.plural(entry, data.droppedCount);
  };
  return (
    <Notice role="alert" text={message()}>
      <button type="button" class="button-primary" onClick={() => downloadRecovery(props.text)}>
        {t().download}
      </button>
      <button
        type="button"
        class="button-secondary"
        onClick={() => (data.recoveryKept ? setAsking(true) : data.dismissRecovery())}
      >
        {data.recoveryKept ? t().deleteCopy : i18n.dict().app.close}
      </button>
      <Show when={asking()}>
        <Confirm
          title={t().deleteTitle}
          body={t().deleteBody}
          ok={t().deleteCopy}
          cancel={i18n.dict().app.cancel}
          danger
          onOk={() => data.dismissRecovery()}
          onCancel={() => setAsking(false)}
        />
      </Show>
    </Notice>
  );
}

/** The banner shows once the app has proved useful. */
export const INSTALL_BANNER_MIN_DAYS = 3;

/** A one-time install offer. After Install or its close button, it never shows again. */
function InstallBanner() {
  const { i18n, data } = useApp();
  const t = () => i18n.dict().settings.install;
  const mode = useInstallMode();
  const install = useInstall();
  const [closed, setClosed] = createSignal(readStorage(STORAGE_INSTALL_BANNER_CLOSED_KEY) !== null);
  const close = () => {
    writeStorage(STORAGE_INSTALL_BANNER_CLOSED_KEY, 'true');
    setClosed(true);
  };
  return (
    <Show when={!closed() && data.observations().length >= INSTALL_BANNER_MIN_DAYS && mode()}>
      {current => (
        <aside class="card notice install-banner" aria-labelledby="install-banner-title">
          <span class="install-banner-text">
            <strong id="install-banner-title">{t().bannerTitle}</strong>
            <span>{t().bannerText}</span>
          </span>
          <button
            type="button"
            class="button-primary"
            onClick={() => {
              close();
              install(current());
            }}
          >
            {t().bannerInstall}
          </button>
          <button type="button" class="icon-button" aria-label={t().bannerClose} onClick={close}>
            <Icon name="close" size={18} />
          </button>
        </aside>
      )}
    </Show>
  );
}

/** The notices above the pages: unreadable data, a failed save, an old backup, a new version. */
export function Notices() {
  const { i18n, data } = useApp();
  const t = () => i18n.dict().notices;
  const updateReady = useUpdateReady();
  const backUp = () => {
    downloadBackupFile(data.exportDataJson());
    data.markBackedUp();
  };
  const backupDue = () =>
    isBackupDue(
      {
        lastBackupDate: data.lastBackupDate(),
        lastSyncDate: data.lastSyncDate(),
        reminderStart: data.backupReminderStart(),
        snoozedUntil: data.backupSnoozedUntil(),
      },
      data.observations(),
      getTodayStr()
    );
  const backUpButton = () => (
    <button type="button" class="button-primary" onClick={backUp}>
      {t().backUpNow}
    </button>
  );
  return (
    <>
      <Show when={data.recoveryData()}>{text => <Recovery text={text()} />}</Show>
      <Show when={data.saveFailed()}>
        <Notice role="alert" text={t().saveFailed}>
          {backUpButton()}
        </Notice>
      </Show>
      <Show when={!data.saveFailed() && backupDue()}>
        <Notice
          role="note"
          text={
            data.lastBackupDate() === null
              ? t().backupNever
              : i18n.format(t().backupOld, { days: BACKUP_REMINDER_DAYS })
          }
        >
          {backUpButton()}
          <button
            type="button"
            class="button-secondary"
            onClick={() => data.snoozeBackupReminder()}
          >
            {t().later}
          </button>
        </Notice>
      </Show>
      <Show when={updateReady()} fallback={<InstallBanner />}>
        <Notice role="status" text={t().updateReady}>
          <button type="button" class="button-primary" onClick={() => applyUpdate()}>
            {t().reload}
          </button>
        </Notice>
      </Show>
    </>
  );
}
