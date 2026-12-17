import type { JSX } from '@solidjs/web';
import { Show, createSignal, onSettled } from 'solid-js';
import { BACKUP_REMINDER_DAYS, isBackupDue } from '../../domain/backupReminder';
import { applyUpdate, isUpdateReady, subscribeToUpdate } from '../../pwa/registerServiceWorker';
import { getTodayStr } from '../../utils/dateUtils';
import { downloadBackupFile } from '../../utils/exportUtils';
import { Confirm } from '../components/Dialog';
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

/** The notices above the pages: unreadable data, a failed save, an old backup, a new version. */
export function Notices() {
  const { i18n, data } = useApp();
  const t = () => i18n.dict().notices;
  const [updateReady, setUpdateReady] = createSignal(isUpdateReady());
  onSettled(() => subscribeToUpdate(() => setUpdateReady(isUpdateReady())));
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
      <Show when={updateReady()}>
        <Notice role="status" text={t().updateReady}>
          <button type="button" class="button-primary" onClick={() => applyUpdate()}>
            {t().reload}
          </button>
        </Notice>
      </Show>
    </>
  );
}
