import { For, Show, createSignal } from 'solid-js';
import { AUTO_BACKUP_INTERVALS, AUTO_BACKUP_KEEP } from '../../domain/autoBackup';
import type { AutoBackupInterval, Snapshot } from '../../domain/autoBackup';
import { MIN_PASSWORD_LENGTH, encryptBackup } from '../../domain/encryptedBackup';
import { downloadBackupFile } from '../../utils/exportUtils';
import { useApp } from '../app/context';
import { Confirm } from '../components/Dialog';
import { Choices, Toggle, useAgo } from './rows';
import { ScopeDialog } from './scopeDialog';

const LONG_DATE = { day: 'numeric', month: 'long', year: 'numeric' } as const;

function FileBackup() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().settings.backup;
  const ago = useAgo();
  const [locked, setLocked] = createSignal(false);
  const [error, setError] = createSignal('');
  const [working, setWorking] = createSignal(false);

  const download = async (event: SubmitEvent) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const saved = () => {
      data.markBackedUp();
      form.reset();
      nav.showToast(t().saved);
    };
    setError('');
    if (!locked()) {
      downloadBackupFile(data.exportDataJson());
      saved();
      return;
    }
    const field = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
    const password = field('password');
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(i18n.format(t().tooShort, { n: MIN_PASSWORD_LENGTH }));
      return;
    }
    if (password !== field('again')) {
      setError(t().mismatch);
      return;
    }
    setWorking(true);
    try {
      downloadBackupFile(await encryptBackup(data.exportDataJson(), password), true);
      saved();
    } catch {
      setError(t().failed);
    }
    setWorking(false);
  };

  return (
    <form class="card settings-panel" onSubmit={download}>
      <h2 class="settings-panel-title">{t().fileTitle}</h2>
      <p class="settings-panel-body">{t().fileBody}</p>
      <Toggle
        label={t().password}
        hint={t().passwordHint}
        checked={locked()}
        onChange={on => {
          setLocked(on);
          setError('');
        }}
      />
      <Show when={locked()}>
        <label class="settings-field">
          {t().passwordLabel}
          <input type="password" name="password" autocomplete="new-password" />
        </label>
        <label class="settings-field">
          {t().confirmLabel}
          <input type="password" name="again" autocomplete="new-password" />
        </label>
      </Show>
      <p class="settings-error" role="alert">
        {error()}
      </p>
      <button type="submit" class="button-primary" disabled={working()}>
        {working() ? t().working : t().download}
      </button>
      <p class="settings-note">
        {data.lastBackupDate()
          ? i18n.format(t().last, { when: ago(data.lastBackupDate() as string) })
          : t().never}
      </p>
    </form>
  );
}

function AutoBackups() {
  const { i18n, data, nav, backups, sharedChart } = useApp();
  const t = () => i18n.dict().settings.backup;
  const ago = useAgo();
  const [asking, setAsking] = createSignal<Snapshot | null>(null);
  const [shared, setShared] = createSignal(false);
  const longDate = (snapshot: Snapshot) => i18n.date(snapshot.date, LONG_DATE);
  const restore = (snapshot: Snapshot) => {
    const before = data.observations();
    data.restore(backups.observationsOf(snapshot));
    setAsking(null);
    nav.showToast(t().restored, () => data.restore(before));
  };
  const ask = async (snapshot: Snapshot) => {
    // An empty chart loses no day
    setShared(data.observations().length > 0 && (await sharedChart.isShared()));
    setAsking(snapshot);
  };
  let confirming = false;
  const confirm = async (snapshot: Snapshot) => {
    // After a second tap, Undo would bring back the copy
    if (confirming) return;
    confirming = true;
    // Another tab can turn on the sync while the question shows
    if (data.observations().length > 0 && (await sharedChart.isShared())) setShared(true);
    else restore(snapshot);
    confirming = false;
  };

  return (
    <>
      <section class="settings-group">
        <h2>{t().autoTitle}</h2>
        <div class="card settings-box">
          <Toggle
            label={t().autoToggle}
            hint={i18n.format(t().autoHint, { n: AUTO_BACKUP_KEEP })}
            checked={backups.settings().on}
            onChange={on => backups.change({ on })}
          />
        </div>
      </section>
      <Show when={backups.settings().on}>
        <Choices<`${AutoBackupInterval}`>
          name="every"
          label={t().every}
          options={AUTO_BACKUP_INTERVALS.map(n => ({ value: `${n}`, label: t().intervals[n] }))}
          value={`${backups.settings().every}`}
          onChange={value => backups.change({ every: Number(value) as AutoBackupInterval })}
        />
      </Show>
      <section class="settings-group">
        <h2>{t().recent}</h2>
        <ul class="card settings-box settings-snapshots">
          <For each={backups.snapshots()} fallback={<li class="settings-empty">{t().noneYet}</li>}>
            {snapshot => (
              <li class="settings-snapshot">
                <span>
                  <strong>{longDate(snapshot)}</strong>
                  <small>
                    {i18n.plural(t().count, snapshot.count)} · {ago(snapshot.date)}
                  </small>
                </span>
                <button
                  type="button"
                  class="button-secondary"
                  aria-label={i18n.format(t().restoreLabel, { date: longDate(snapshot) })}
                  onClick={() => void ask(snapshot)}
                >
                  {t().restore}
                </button>
              </li>
            )}
          </For>
        </ul>
        <p class="settings-note">{t().autoNote}</p>
      </section>
      <Show when={asking()}>
        {snapshot => {
          const title = () => i18n.format(t().restoreTitle, { date: longDate(snapshot()) });
          const body = () =>
            i18n.format(t().restoreBody, { count: i18n.plural(t().count, snapshot().count) });
          return (
            <Show
              when={shared()}
              fallback={
                <Confirm
                  title={title()}
                  body={body()}
                  ok={t().restore}
                  cancel={i18n.dict().app.cancel}
                  onOk={() => void confirm(snapshot())}
                  onCancel={() => setAsking(null)}
                />
              }
            >
              <ScopeDialog
                title={title()}
                body={body()}
                texts={i18n.dict().settings.restore.scope}
                onOk={() => restore(snapshot())}
                onCancel={() => setAsking(null)}
              />
            </Show>
          );
        }}
      </Show>
    </>
  );
}

export function BackupPage() {
  return (
    <>
      <FileBackup />
      <AutoBackups />
    </>
  );
}
