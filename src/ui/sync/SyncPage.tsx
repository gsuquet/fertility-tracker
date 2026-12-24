import { For, Match, Show, Switch, createSignal, onSettled } from 'solid-js';
import type { ActivityEntry } from '../../domain/sync/activity';
import type { DeviceRecord } from '../../sync/keyStore';
import type { DeviceEntry } from '../../sync/membership';
import { readStorage, removeStorage } from '../../utils/storage';
import {
  STORAGE_LAST_SYNC_AT_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../utils/storageKeys';
import { signInAgain } from '../../utils/signIn';
import { failureCodeOf, failureOf, isStale, isStorageBlocked } from '../../utils/syncFailure';
import type { SyncFailure } from '../../utils/syncFailure';
import { useApp } from '../app/context';
import { Confirm } from '../components/Dialog';
import { Group, Row } from '../settings/rows';
import type { SyncServices } from '../state/sync';
import { ConflictsDialog, InviteDialog, JoinDialog, removeDemoDays } from './flows';
import { EntryDialog, RecoveryCodeDialog } from './parts';

type Failure = SyncFailure | 'undoFirstShort';
type Dialog =
  | 'name'
  | 'recover'
  | 'link'
  | 'off'
  | 'delete'
  | 'conflicts'
  | { invite: DeviceRecord['role'] }
  | { join: string }
  | { remove: DeviceEntry }
  | { code: string };

const JUST_NOW_MS = 60_000;

/** The detail of Sync now: when the last sync ran. */
export function lastSyncText(
  s: { syncedJustNow: string; lastSyncToday: string; lastSync: string; notSynced: string },
  locale: string,
  time: number | null,
  date: string | null,
  now: number
) {
  if (time === null) {
    if (date === null) return s.notSynced;
    const day = new Date(`${date}T12:00:00`).toLocaleDateString(locale, { dateStyle: 'medium' });
    return s.lastSync.replace('{date}', day);
  }
  if (now - time < JUST_NOW_MS) return s.syncedJustNow;
  const at = new Date(time);
  if (at.toDateString() === new Date(now).toDateString()) {
    return s.lastSyncToday.replace('{time}', at.toLocaleTimeString(locale, { timeStyle: 'short' }));
  }
  return s.lastSync.replace(
    '{date}',
    at.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
  );
}

/**
 * The record of this device and the actions on it, shared by the devices page and the partner
 * page. The record loads when the page opens.
 */
function useSyncPanel() {
  const { i18n, sync, data } = useApp();
  const [record, setRecord] = createSignal<DeviceRecord | null | undefined>(undefined);
  const [blocked, setBlocked] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [failure, setFailure] = createSignal<Failure | null>(null);
  const [failureCode, setFailureCode] = createSignal<string | null>(null);
  const [dialog, setDialog] = createSignal<Dialog | null>(null);
  const [members, setMembers] = createSignal<DeviceEntry[] | null>(null);

  const failWith = (error: unknown, recovering = false) => {
    setFailure(failureOf(error, recovering));
    setFailureCode(failureCodeOf(error));
  };
  const reload = () =>
    sync
      .services()
      .then(({ keyStore }) => keyStore.load())
      .then(setRecord);

  /** Removes the sync values of this device. Its own observations stay. */
  const forgetSync = () => {
    for (const key of [
      STORAGE_SYNC_STATE_KEY,
      STORAGE_SYNC_CONFLICTS_KEY,
      STORAGE_SHARED_CHART_KEY,
      STORAGE_SHARED_READ_KEY,
      STORAGE_LAST_SYNC_AT_KEY,
    ]) {
      removeStorage(key);
    }
    sync.log({ kind: 'left' });
    return { record: null };
  };

  /** Runs an action, then shows the new record and the new recovery code. */
  const run = async (
    action: (services: SyncServices) => Promise<{ record: DeviceRecord | null; code?: string }>,
    recovering = false
  ) => {
    setBusy(true);
    setFailure(null);
    try {
      const result = await sync.withSync(action);
      setRecord(result.record);
      setDialog(result.code ? { code: result.code } : null);
      if (result.record) void sync.syncNow();
      if (result.record?.role === 'owner') void loadMembers();
    } catch (error) {
      failWith(error, recovering);
      // A recovery can save the record before its new code fails: the page follows the key store
      await reload().catch(() => undefined);
    }
    setBusy(false);
  };

  /** The record of the key store, when another tab saved one after the page opened. */
  const existing = async (keyStore: SyncServices['keyStore']) => {
    const current = await keyStore.load();
    return current && { record: current };
  };

  const loadMembers = async (
    action?: (services: SyncServices, record: DeviceRecord) => Promise<void>
  ) => {
    setBusy(true);
    setFailure(null);
    try {
      const list = await sync.withSync(async services => {
        const { listMembers } = await import('../../sync/membership');
        const current = (await services.keyStore.load()) as DeviceRecord;
        if (action) await action(services, current);
        return listMembers(services.relay, services.keyStore, current);
      });
      setMembers(list);
    } catch (error) {
      failWith(error);
    }
    setBusy(false);
  };

  onSettled(() => {
    reload().then(
      found => {
        if (found?.role === 'owner') void loadMembers();
      },
      error => (isStorageBlocked(error) ? setBlocked(true) : failWith(error))
    );
  });

  return {
    record,
    blocked,
    busy,
    failure,
    failureCode,
    dialog,
    setDialog,
    members,
    open: (next: Dialog) => {
      setFailure(null);
      setDialog(next);
    },
    turnOn: (name: string) =>
      run(async ({ relay, keyStore }) => {
        const found = await existing(keyStore);
        if (found) return found;
        removeDemoDays(data);
        const { createVault } = await import('../../sync/deviceVault');
        const made = await createVault(relay, keyStore, name);
        return { record: made.record, code: made.recoveryCode };
      }),
    recover: (typed: string, name: string) => {
      if (data.undoChange() !== null) return setFailure('undoFirstShort');
      return run(async ({ relay, keyStore }) => {
        const found = await existing(keyStore);
        if (found) return found;
        removeDemoDays(data);
        const { recoverWithCode } = await import('../../sync/membership');
        const made = await recoverWithCode(relay, keyStore, typed, name);
        sync.log({ kind: 'joined' });
        return { record: made.record, code: made.recoveryCode };
      }, true);
    },
    newCode: () =>
      run(async ({ relay, keyStore }) => {
        const current = (await keyStore.load()) as DeviceRecord;
        const { newRecoveryCode } = await import('../../sync/membership');
        const made = await newRecoveryCode(relay, keyStore, current);
        return { record: made.record, code: made.recoveryCode };
      }),
    turnOff: () =>
      run(async ({ keyStore }) => {
        await keyStore.clear();
        return forgetSync();
      }),
    deleteShared: () =>
      run(async ({ relay, keyStore }) => {
        const { deleteSharedVault } = await import('../../sync/membership');
        await deleteSharedVault(relay, keyStore, (await keyStore.load()) as DeviceRecord);
        return forgetSync();
      }),
    remove: (member: DeviceEntry) =>
      loadMembers(async ({ relay, keyStore }, current) => {
        const { removeDevice } = await import('../../sync/membership');
        const result = await removeDevice(relay, keyStore, current, member.id);
        sync.log({ kind: 'removed', reason: nameOf(i18n.dict().sync, member) });
        if (result.recoveryCode) setDialog({ code: result.recoveryCode });
      }),
    joined: () => {
      setDialog(null);
      void reload().then(found => {
        if (found?.role === 'owner') void loadMembers();
      });
    },
    loadMembers,
    syncNow: async () => {
      setBusy(true);
      setFailure(null);
      await sync.syncNow();
      setBusy(false);
    },
    s: () => i18n.dict().sync,
  };
}

type Panel = ReturnType<typeof useSyncPanel>;

/** The failure of an action, or of the last sync, with a way to try again. */
function SyncAlert(props: { panel: Panel; now: number }) {
  const { sync, i18n } = useApp();
  const p = props.panel;
  const s = p.s;
  const lastError = () => (p.record() ? sync.lastError() : null);
  const stale = () => (p.record() && isStale(sync.lastSyncedAt(), props.now) ? 'stale' : null);
  // The reason of the last sync comes before the error of an earlier one
  const held = () => (p.record() && p.failure() === null ? sync.held() : null);
  const shown = () => p.failure() ?? (lastError() ? failureOf(lastError()) : stale());
  const text = () => {
    const reason = held();
    const alert = shown();
    if (reason) return s().held[reason];
    if (!alert) return null;
    return alert === 'failed' && code()
      ? `${s()[alert]} ${i18n.format(s().errorCode, { code: code() as string })}`
      : s()[alert];
  };
  const code = () => (p.failure() ? p.failureCode() : failureCodeOf(lastError()));
  const entering = () => p.dialog() === 'recover';
  return (
    <Show when={!entering() && text()}>
      {message => (
        <div class="card sync-alert-card">
          <p role="alert">{message()}</p>
          <Switch>
            <Match when={!held() && shown() === 'signIn'}>
              <button type="button" class="button-secondary" onClick={() => signInAgain()}>
                {s().reload}
              </button>
            </Match>
            <Match when={p.record() && p.failure() === null}>
              <button
                type="button"
                class="button-secondary"
                disabled={p.busy()}
                onClick={() => void p.syncNow()}
              >
                {s().tryAgain}
              </button>
            </Match>
          </Switch>
        </div>
      )}
    </Show>
  );
}

function activityText(i18n: ReturnType<typeof useApp>['i18n'], entry: ActivityEntry) {
  const a = i18n.dict().sync.activity;
  const text = a[entry.kind];
  if (typeof text !== 'string') return i18n.plural(text, entry.n as number);
  return entry.reason && (entry.kind === 'invited' || entry.kind === 'removed')
    ? `${text}: ${entry.reason}`
    : text;
}

/** What the sync did, newest first. */
function Activity() {
  const { i18n, sync } = useApp();
  const s = () => i18n.dict().sync;
  const when = (at: number) => {
    const date = new Date(at);
    const today = date.toDateString() === new Date().toDateString();
    return today
      ? date.toLocaleTimeString(i18n.locale(), { timeStyle: 'short' })
      : date.toLocaleString(i18n.locale(), { dateStyle: 'medium', timeStyle: 'short' });
  };
  return (
    <section class="settings-group">
      <h2>{s().activityTitle}</h2>
      <ul class="card settings-box sync-activity">
        <For each={sync.activity()} fallback={<li class="settings-empty">{s().activityEmpty}</li>}>
          {entry => (
            <li class={['sync-activity-entry', { 'sync-activity-error': entry.kind === 'error' }]}>
              <span>{activityText(i18n, entry)}</span>
              <time>{when(entry.at)}</time>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

/** The dialogs that the rows open. */
function Dialogs(props: { panel: Panel }) {
  const { i18n } = useApp();
  const p = props.panel;
  const s = p.s;
  const reading = () => p.record()?.role === 'reader';
  const of = <K extends string>(key: K) => {
    const open = p.dialog();
    return typeof open === 'object' && open !== null && key in open
      ? (open as Record<K, unknown>)
      : null;
  };
  const close = () => p.setDialog(null);
  return (
    <Switch>
      <Match when={p.dialog() === 'name'}>
        <EntryDialog
          title={s().nameTitle}
          note={s().nameNote}
          action={s().nameContinue}
          withName
          working={p.busy()}
          error={null}
          onSubmit={(_, name) => void p.turnOn(name)}
          onCancel={close}
        />
      </Match>
      <Match when={p.dialog() === 'recover'}>
        <EntryDialog
          title={s().enterTitle}
          note={s().enterNote}
          label={s().codeLabel}
          action={s().recoverAction}
          withName
          working={p.busy()}
          error={p.failure() ? s()[p.failure() as Failure] : null}
          onSubmit={(code, name) => void p.recover(code, name)}
          onCancel={close}
        />
      </Match>
      <Match when={p.dialog() === 'link'}>
        <EntryDialog
          title={s().linkTitle}
          note={s().linkNote}
          label={s().inviteLinkLabel}
          action={s().joinAction}
          withName={false}
          working={false}
          error={null}
          onSubmit={link =>
            p.setDialog({ join: link.includes('#') ? link.slice(link.indexOf('#')) : '' })
          }
          onCancel={close}
        />
      </Match>
      <Match when={p.dialog() === 'conflicts'}>
        <ConflictsDialog onClose={close} />
      </Match>
      <Match when={p.dialog() === 'delete'}>
        <Confirm
          title={s().deleteSharedTitle}
          body={s().deleteSharedMessage}
          ok={s().deleteSharedConfirm}
          cancel={i18n.dict().app.cancel}
          danger
          onOk={() => void p.deleteShared()}
          onCancel={close}
        />
      </Match>
      <Match when={p.dialog() === 'off'}>
        <Confirm
          title={reading() ? s().stopViewingTitle : s().turnOffTitle}
          body={reading() ? s().stopViewingMessage : s().turnOffMessage}
          ok={reading() ? s().stopViewing : s().turnOffConfirm}
          cancel={i18n.dict().app.cancel}
          danger
          onOk={() => void p.turnOff()}
          onCancel={close}
        />
      </Match>
      <Match when={of('invite') as { invite: DeviceRecord['role'] } | null}>
        {open => (
          <InviteDialog
            invited={open().invite}
            onClose={() => {
              close();
              void p.loadMembers();
            }}
          />
        )}
      </Match>
      <Match when={of('join') as { join: string } | null}>
        {open => <JoinDialog fragment={open().join} onClose={p.joined} />}
      </Match>
      <Match when={of('remove') as { remove: DeviceEntry } | null}>
        {open => (
          <Confirm
            title={i18n.format(s().removeTitle, { name: nameOf(s(), open().remove) })}
            body={open().remove.role === 'owner' ? s().removeOwnerMessage : s().removeMessage}
            ok={s().deviceRemove}
            cancel={i18n.dict().app.cancel}
            danger
            onOk={() => {
              close();
              void p.remove(open().remove);
            }}
            onCancel={close}
          />
        )}
      </Match>
      <Match when={of('code') as { code: string } | null}>
        {open => <RecoveryCodeDialog code={open().code} onDone={close} />}
      </Match>
    </Switch>
  );
}

export const nameOf = (
  s: { deviceRecovery: string; deviceNoName: string },
  member: DeviceEntry
): string => (member.kind === 'recovery' ? s.deviceRecovery : (member.name ?? s.deviceNoName));

function Members(props: { panel: Panel; only?: DeviceRecord['role'] }) {
  const p = props.panel;
  const s = p.s;
  const shown = () =>
    (p.members() ?? []).filter(
      m => !props.only || (m.kind !== 'recovery' && m.role === props.only)
    );
  return (
    <Show when={shown().length}>
      <ul class="card settings-box sync-members">
        <For each={shown()}>
          {member => (
            <li class="settings-snapshot">
              <span>
                <strong>{nameOf(s(), member)}</strong>
                <small>
                  {member.kind === 'recovery'
                    ? s().deviceRecoveryHint
                    : [
                        member.kind === 'this' ? s().deviceThis : null,
                        member.role === 'owner' ? s().deviceOwner : s().deviceReader,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                </small>
              </span>
              <Show when={member.kind === 'other'}>
                <button
                  type="button"
                  class="button-secondary"
                  aria-label={`${s().deviceRemove} ${nameOf(s(), member)}`}
                  disabled={p.busy()}
                  onClick={() => p.open({ remove: member })}
                >
                  {s().deviceRemove}
                </button>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** Sync now, with the time of the last sync. */
function SyncNow(props: { panel: Panel; now: number }) {
  const { i18n, sync, data } = useApp();
  const p = props.panel;
  const date = () =>
    p.record()?.role === 'reader' ? readStorage(STORAGE_SHARED_READ_KEY) : data.lastSyncDate();
  return (
    <div class="card settings-status">
      <span class="settings-status-text">
        <strong>{p.s().group}</strong>
        <span>
          {p.busy()
            ? p.s().syncing
            : lastSyncText(p.s(), i18n.locale(), sync.lastSyncedAt(), date(), props.now)}
        </span>
      </span>
      <button
        type="button"
        class="button-secondary"
        disabled={p.busy()}
        onClick={() => void p.syncNow()}
      >
        {p.s().syncNow}
      </button>
    </div>
  );
}

/** The devices that share the chart, and the sync of this device. */
export function DevicesPage(props: { now?: number }) {
  const { i18n, sync } = useApp();
  const p = useSyncPanel();
  const s = p.s;
  const now = () => props.now ?? Date.now();
  return (
    <>
      <SyncAlert panel={p} now={now()} />
      <Show when={p.blocked()}>
        <p class="card settings-disclaimer">{s().blocked}</p>
      </Show>
      <Switch>
        <Match when={p.record() === null && !p.blocked()}>
          <Group title={s().group} note={s().offNote}>
            <Row
              icon="share"
              label={s().turnOn}
              hint={s().turnOnHint}
              onClick={() => p.open('name')}
            />
            <Row
              icon="lock"
              label={s().recover}
              hint={s().recoverHint}
              onClick={() => p.open('recover')}
            />
            <Row
              icon="link"
              label={s().joinLink}
              hint={s().joinLinkHint}
              onClick={() => p.open('link')}
            />
          </Group>
        </Match>
        <Match when={p.record()}>
          {record => (
            <>
              <SyncNow panel={p} now={now()} />
              <Show when={record().role === 'owner'}>
                <Show when={sync.conflicts().length}>
                  <Group title={s().conflicts}>
                    <Row
                      icon="warn"
                      label={i18n.plural(s().conflictsCount, sync.conflicts().length)}
                      onClick={() => p.open('conflicts')}
                    />
                  </Group>
                </Show>
                <section class="settings-group">
                  <h2>{s().devices}</h2>
                  <Members panel={p} />
                  <p class="settings-note">{s().devicesNote}</p>
                </section>
                <Group title={s().group}>
                  <Row
                    icon="phone"
                    label={s().invite}
                    hint={s().inviteHint}
                    onClick={() => p.open({ invite: 'owner' })}
                  />
                  <Row
                    icon="lock"
                    label={s().newCode}
                    hint={s().newCodeHint}
                    onClick={() => void p.newCode()}
                  />
                </Group>
              </Show>
              <Activity />
              <button
                type="button"
                class="settings-danger"
                disabled={p.busy()}
                onClick={() => p.open('off')}
              >
                {record().role === 'reader' ? s().stopViewing : s().turnOff}
              </button>
              <Show when={record().role === 'owner'}>
                <button
                  type="button"
                  class="settings-danger"
                  disabled={p.busy()}
                  onClick={() => p.open('delete')}
                >
                  {s().deleteShared}
                </button>
              </Show>
            </>
          )}
        </Match>
      </Switch>
      <Dialogs panel={p} />
    </>
  );
}

/** The partner who reads the chart, or the chart of a partner on this device. */
export function PartnerPage() {
  const { nav } = useApp();
  const p = useSyncPanel();
  const s = p.s;
  return (
    <>
      <SyncAlert panel={p} now={Date.now()} />
      <Switch>
        <Match when={p.record() === null}>
          <p class="card settings-disclaimer">{s().partnerOff}</p>
          <button type="button" class="button-primary" onClick={() => nav.openSettings('devices')}>
            {s().turnOn}
          </button>
        </Match>
        <Match when={p.record()?.role === 'reader'}>
          <p class="card settings-disclaimer">{s().partnerReader}</p>
          <button
            type="button"
            class="settings-danger"
            disabled={p.busy()}
            onClick={() => p.open('off')}
          >
            {s().stopViewing}
          </button>
        </Match>
        <Match when={p.record()?.role === 'owner'}>
          <p class="card settings-disclaimer">{s().partnerNote}</p>
          <Members panel={p} only="reader" />
          <button
            type="button"
            class="button-primary"
            disabled={p.busy()}
            onClick={() => p.open({ invite: 'reader' })}
          >
            {s().invitePartner}
          </button>
        </Match>
      </Switch>
      <Dialogs panel={p} />
    </>
  );
}
