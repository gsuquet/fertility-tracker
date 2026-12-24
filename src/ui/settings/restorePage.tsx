import { Match, Show, Switch, createEffect, createSignal } from 'solid-js';
import { summarizeObservations } from '../../domain/backupImport';
import type { ImportMode } from '../../domain/backupImport';
import { decryptBackup, parseEncryptedBackup } from '../../domain/encryptedBackup';
import type { EncryptedBackup } from '../../domain/encryptedBackup';
import { parseObservationData } from '../../domain/storageFormat';
import { BACKUP_EXTENSION } from '../../utils/exportUtils';
import { useApp } from '../app/context';
import { Choices } from './rows';
import { ScopeDialog } from './scopeDialog';

const LONG_DATE = { day: 'numeric', month: 'long', year: 'numeric' } as const;

type Step =
  | { kind: 'pick'; error?: 'invalid' }
  | { kind: 'locked'; backup: EncryptedBackup; error?: 'wrong'; working?: boolean }
  | { kind: 'preview'; text: string };

/** Reads a backup file, asks for its password if it has one, and shows what the restore changes. */
export function RestorePage() {
  const { i18n, data, nav, sharedChart } = useApp();
  const t = () => i18n.dict().settings.restore;
  const [asking, setAsking] = createSignal<string | null>(null);
  const [step, setStep] = createSignal<Step>({ kind: 'pick' });
  const [mode, setMode] = createSignal<ImportMode>('merge');

  // The contents decide, not the extension: a .ftbackup file and an old .json file both work
  const read = (text: string) => {
    // The question was about the file before this one
    setAsking(null);
    const backup = parseEncryptedBackup(text);
    if (backup) setStep({ kind: 'locked', backup });
    else if (parseObservationData(text)) setStep({ kind: 'preview', text });
    else setStep({ kind: 'pick', error: 'invalid' });
  };
  // A backup file opened with the app, at the start or while the page shows
  createEffect(
    () => nav.launched(),
    file => {
      if (!file) return;
      nav.takeLaunched();
      read(file.text);
    }
  );
  const choose = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    input.value = '';
    read(text);
  };
  const unlock = async (event: SubmitEvent, backup: EncryptedBackup) => {
    event.preventDefault();
    const field = (event.currentTarget as HTMLFormElement).elements.namedItem('password');
    setStep({ kind: 'locked', backup, working: true });
    const plain = await decryptBackup(backup, (field as HTMLInputElement).value);
    if (plain === null) setStep({ kind: 'locked', backup, error: 'wrong' });
    else read(plain);
  };
  const restore = (text: string) => {
    data.importDataJson(text, data.observations().length ? mode() : 'replace');
    nav.go('today');
    nav.showToast(t().done, () => data.undoLastChange());
  };
  // Replace deletes days, and a synced device can delete them on all its devices
  const check = async (text: string) => {
    const replaces = data.observations().length > 0 && mode() === 'replace';
    if (replaces && (await sharedChart.isShared())) setAsking(text);
    else restore(text);
  };

  const picker = () => (
    <label
      class={['settings-file', step().kind === 'pick' ? 'button-primary' : 'button-secondary']}
    >
      {step().kind === 'pick' ? t().choose : t().other}
      <input
        type="file"
        class="sr"
        accept={`.${BACKUP_EXTENSION},.json,application/json`}
        onChange={e => void choose(e.currentTarget)}
      />
    </label>
  );

  return (
    <>
      <Switch>
        <Match when={step().kind === 'pick' && (step() as { error?: string })}>
          {pick => (
            <section class="card settings-panel">
              <p class="settings-panel-body">{t().intro}</p>
              <p class="settings-error" role="alert">
                {pick().error ? t().invalid : ''}
              </p>
              {picker()}
            </section>
          )}
        </Match>
        <Match when={step().kind === 'locked' && (step() as Extract<Step, { kind: 'locked' }>)}>
          {locked => (
            <form class="card settings-panel" onSubmit={e => unlock(e, locked().backup)}>
              <p class="settings-panel-body">{t().locked}</p>
              <label class="settings-field">
                {t().password}
                <input type="password" name="password" autocomplete="current-password" />
              </label>
              <p class="settings-error" role="alert">
                {locked().error ? t().wrong : ''}
              </p>
              <button type="submit" class="button-primary" disabled={locked().working}>
                {locked().working ? t().unlocking : t().unlock}
              </button>
              {picker()}
            </form>
          )}
        </Match>
        <Match when={step().kind === 'preview' && (step() as Extract<Step, { kind: 'preview' }>)}>
          {preview => (
            <Preview
              text={preview().text}
              mode={mode()}
              onMode={setMode}
              onOk={text => void check(text)}
            />
          )}
        </Match>
      </Switch>
      <Show when={step().kind === 'preview'}>{picker()}</Show>
      <Show when={asking()}>
        {text => (
          <ScopeDialog
            title={t().replaceTitle}
            body={i18n.format(t().replaceBody, {
              count: i18n.plural(i18n.dict().settings.backup.count, data.observations().length),
            })}
            texts={t().scope}
            onOk={() => restore(text())}
            onCancel={() => setAsking(null)}
          />
        )}
      </Show>
    </>
  );
}

function Preview(props: {
  text: string;
  mode: ImportMode;
  onMode: (mode: ImportMode) => void;
  onOk: (text: string) => void;
}) {
  const { i18n, data } = useApp();
  const t = () => i18n.dict().settings.restore;
  const parsed = () =>
    parseObservationData(props.text) as NonNullable<ReturnType<typeof parseObservationData>>;
  const summary = () => summarizeObservations(parsed().observations);
  const counts = () => {
    const mine = new Set(data.observations().map(o => o.date));
    const replaced = parsed().observations.filter(o => mine.has(o.date)).length;
    return { added: summary().count - replaced, replaced };
  };
  const count = (n: number) => i18n.plural(i18n.dict().settings.backup.count, n);
  return (
    <section class="card settings-panel">
      <p class="settings-panel-body">
        {summary().count
          ? i18n.format(t().summary, {
              count: count(summary().count),
              first: i18n.date(summary().firstDate as string, LONG_DATE),
              last: i18n.date(summary().lastDate as string, LONG_DATE),
            })
          : t().empty}
      </p>
      <Show when={parsed().droppedCount}>
        <p class="settings-error">{i18n.plural(t().dropped, parsed().droppedCount)}</p>
      </Show>
      <Show when={data.observations().length}>
        <Choices<ImportMode>
          name="mode"
          label={t().mode}
          options={[
            { value: 'merge', label: t().merge, hint: i18n.format(t().mergeHint, counts()) },
            {
              value: 'replace',
              label: t().replace,
              hint: i18n.format(t().replaceHint, { count: count(data.observations().length) }),
            },
          ]}
          value={props.mode}
          onChange={props.onMode}
        />
      </Show>
      <button type="button" class="button-primary" onClick={() => props.onOk(props.text)}>
        {t().ok}
      </button>
    </section>
  );
}
