import { createEffect, createSignal, onSettled } from 'solid-js';
import { addActivity, parseActivity } from '../../domain/sync/activity';
import type { ActivityEntry } from '../../domain/sync/activity';
import { compareClocks } from '../../domain/sync/clock';
import type { SyncConflict } from '../../domain/sync/merge';
import { toObservation } from '../../domain/storedObservations';
import { sameUserDays } from '../../domain/sync/engine';
import { parseConflicts, parseSyncState, serializeConflicts } from '../../domain/sync/syncStorage';
import { parseVaultDays, toObservationInputs } from '../../domain/sync/vaultContent';
import type { VaultError } from '../../sync/deviceVault';
import type { KeyStore } from '../../sync/keyStore';
import type { RelayClient } from '../../sync/relayClient';
import type { ObservationStore, SyncReport } from '../../sync/syncRunner';
import type { ObservationInput } from '../../types/crms';
import { onStorageFailure, readStorage, removeStorage, writeStorage } from '../../utils/storage';
import {
  STORAGE_LAST_SYNC_AT_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_SYNC_ACTIVITY_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../utils/storageKeys';
import { failureOf, isOutOfVault } from '../../utils/syncFailure';
import type { SyncFailure } from '../../utils/syncFailure';
import type { CycleData } from './cycleData';

/** A page that becomes visible syncs only when the last sync started this long ago. */
export const VISIBLE_SYNC_INTERVAL_MS = 60_000;
/** A change syncs after this time without a new change. */
export const CHANGE_SYNC_DELAY_MS = 5_000;

export interface SyncServices {
  relay: RelayClient;
  keyStore: KeyStore;
  runner: typeof import('../../sync/syncRunner');
}

/** The sync code loads at the start. A device without a record does not call the relay. */
const loadServices = async (): Promise<SyncServices> => {
  const [runner, relayClient, keyStore] = await Promise.all([
    import('../../sync/syncRunner'),
    import('../../sync/relayClient'),
    import('../../sync/keyStore'),
  ]);
  return { runner, relay: relayClient.createRelayClient(), keyStore: keyStore.openKeyStore() };
};

/** One sync at a time for all the tabs, when the browser has Web Locks. */
const withSyncLock = <T>(run: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request('fertility-tracker-sync', run) : run();

/** The end of one sync. `notLoaded` when the key store or the code did not load. */
export type SyncOutcome = SyncReport | { status: 'notLoaded' };

const HELD = ['cancelled', 'busy', 'notSaved', 'notLoaded'] as const;

/** Why the last sync did not finish, without an error of the vault: a key of `sync.held`. */
export type SyncHeld = Extract<SyncReport, { status: 'skipped' }>['reason'] | (typeof HELD)[number];

const heldOf = (outcome: SyncOutcome): SyncHeld | null =>
  outcome.status === 'skipped'
    ? outcome.reason
    : (HELD.find(status => status === outcome.status) ?? null);

/**
 * Why no day is deleted: a key of `sync.held` or of `sync`. `unsent` when the device left the vault
 * with days that the vault does not have.
 */
export type DeleteRefusal = { held: SyncHeld } | { failure: SyncFailure } | { unsent: true };

const refusalOf = (outcome: SyncOutcome): DeleteRefusal | null => {
  if (outcome.status === 'error') return { failure: failureOf(outcome.error) };
  const held = heldOf(outcome);
  return held && { held };
};

const storedState = () => parseSyncState(readStorage(STORAGE_SYNC_STATE_KEY));

const storedSyncTime = (): number | null => {
  const time = Number(readStorage(STORAGE_LAST_SYNC_AT_KEY) ?? Number.NaN);
  return Number.isFinite(time) ? time : null;
};
const storedConflicts = () => parseConflicts(readStorage(STORAGE_SYNC_CONFLICTS_KEY));
const storedSharedDays = (): ObservationInput[] | null => {
  const text = readStorage(STORAGE_SHARED_CHART_KEY);
  if (text === null) return null;
  try {
    const days = parseVaultDays(JSON.parse(text));
    return days && toObservationInputs(days);
  } catch {
    return null;
  }
};

/** A question to the user before the sync deletes days on this device. */
export interface DeletionQuestion {
  count: number;
  answer: (ok: boolean) => void;
}

export type Sync = ReturnType<typeof createSync>;

type SyncData = Pick<
  CycleData,
  | 'observations'
  | 'saveFailed'
  | 'recoveryData'
  | 'applySyncedObservations'
  | 'markSynced'
  | 'lastSyncDate'
  | 'saveObservation'
  | 'deleteObservation'
>;

/**
 * The sync of the device: at the start, when the page becomes visible, when the browser goes
 * online and a few seconds after a change.
 */
export function createSync(data: SyncData, load: () => Promise<SyncServices> = loadServices) {
  let loaded: Promise<SyncServices> | null = null;
  // The syncs and the actions of this tab, one after the other
  let queue: Promise<unknown> = Promise.resolve();
  // A sync that did not start yet. A new call does not add a second one.
  let waiting: Promise<SyncOutcome> | null = null;
  let lastStart = 0;
  let appliedBySync = false;
  let sharedText = readStorage(STORAGE_SHARED_CHART_KEY);
  const [lastError, setLastError] = createSignal<VaultError | null>(null);
  const [held, setHeld] = createSignal<SyncHeld | null>(null);
  const [hasRecord, setHasRecord] = createSignal<boolean | null>(null);
  const [failures, setFailures] = createSignal(0);
  const [lastSyncedAt, setLastSyncedAt] = createSignal(storedSyncTime());
  const [conflicts, setConflicts] = createSignal<SyncConflict[]>(storedConflicts());
  const [sharedDays, setSharedDays] = createSignal(storedSharedDays());
  const [activity, setActivity] = createSignal(
    parseActivity(readStorage(STORAGE_SYNC_ACTIVITY_KEY))
  );
  const [question, setQuestion] = createSignal<DeletionQuestion | null>(null);

  const log = (entry: Omit<ActivityEntry, 'at'>) => {
    // The signal has a new list only after the next flush: two entries can come before it
    const list = parseActivity(readStorage(STORAGE_SYNC_ACTIVITY_KEY));
    const next = addActivity(list, { at: Date.now(), ...entry });
    writeStorage(STORAGE_SYNC_ACTIVITY_KEY, JSON.stringify(next));
    setActivity(next);
  };
  const saveSyncTime = () => {
    const time = Date.now();
    if (writeStorage(STORAGE_LAST_SYNC_AT_KEY, String(time))) setLastSyncedAt(time);
  };
  const endSync = (error: VaultError | null) => {
    setLastError(error);
    setFailures(count => (error ? count + 1 : 0));
    if (error) log({ kind: 'error', reason: error.reason });
  };
  const note = (report: SyncReport) => {
    setHeld(heldOf(report));
    if (report.status === 'skipped') return;
    endSync(report.status === 'error' ? report.error : null);
    if (report.status === 'read') {
      saveSyncTime();
      log({ kind: 'read' });
    }
    if (report.status !== 'synced') return;
    data.markSynced();
    saveSyncTime();
    const { received, conflicts: lost } = report;
    if (received) log({ kind: 'received', n: received });
    if (lost) log({ kind: 'conflict', n: lost });
    if (!received && !lost) log({ kind: 'synced' });
  };
  const readStored = () => {
    setConflicts(storedConflicts());
    setLastSyncedAt(storedSyncTime());
    setActivity(parseActivity(readStorage(STORAGE_SYNC_ACTIVITY_KEY)));
    const text = readStorage(STORAGE_SHARED_CHART_KEY);
    if (text === sharedText) return;
    sharedText = text;
    setSharedDays(storedSharedDays());
  };

  const services = () => {
    // A failed load loads again at the next call
    loaded ??= load().catch(error => {
      loaded = null;
      throw error;
    });
    return loaded;
  };

  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(() => withSyncLock(work)).finally(readStored);
    queue = next.catch(() => undefined);
    return next;
  };

  const confirmDeletions = (dates: string[]) =>
    new Promise<boolean>(resolve =>
      setQuestion({
        count: dates.length,
        answer: ok => {
          setQuestion(null);
          resolve(ok);
        },
      })
    );

  const store: ObservationStore = {
    observations: data.observations,
    saveFailed: data.saveFailed,
    recoveryData: data.recoveryData,
    applySyncedObservations: (observations, changed) => {
      appliedBySync = true;
      const ok = data.applySyncedObservations(observations, changed);
      if (!ok) appliedBySync = false;
      return ok;
    },
  };

  const syncNow = (): Promise<SyncOutcome> => {
    if (waiting) return waiting;
    const next = exclusive(async (): Promise<SyncOutcome> => {
      waiting = null;
      lastStart = Date.now();
      try {
        const { runner, relay, keyStore } = await services();
        const record = await keyStore.load();
        try {
          const report = await runner.runSync({
            relay,
            keyStore,
            record,
            store,
            now: Date.now(),
            confirmDeletions,
          });
          note(report);
          return report;
        } finally {
          setHasRecord(record !== null);
        }
      } catch {
        // The key store or the code did not load: the next event loads it again
        loaded = null;
        setHeld('notLoaded');
        return { status: 'notLoaded' };
      }
    });
    waiting = next;
    return next;
  };

  const resolveConflict = (shown: SyncConflict, restore: boolean) =>
    exclusive(async () => {
      // Another tab or a sync can change the list: the stored list is the current one
      const list = storedConflicts();
      const conflict = list.find(
        item => item.date === shown.date && compareClocks(item.clock, shown.clock) === 0
      );
      if (!conflict) return;
      if (restore) {
        const current = data.observations().find(o => o.date === shown.date);
        if (conflict.day !== null) {
          // The Peak Day mark has its own clock: the current mark stays
          data.saveObservation({
            date: shown.date,
            ...conflict.day,
            isManualPeak: current?.isManualPeak,
          });
        } else if (current) {
          data.deleteObservation(current.id);
        }
      }
      writeStorage(
        STORAGE_SYNC_CONFLICTS_KEY,
        serializeConflicts(list.filter(item => item !== conflict))
      );
    });

  const withSync = <T>(action: (loaded: SyncServices) => Promise<T>): Promise<T> =>
    exclusive(async () => {
      const ready = await services();
      try {
        return await action(ready);
      } finally {
        // An action can save or delete the record
        const record = await ready.keyStore.load().catch(() => undefined);
        if (record !== undefined) {
          setHasRecord(record !== null);
          if (record === null) {
            endSync(null);
            setHeld(null);
          }
        }
      }
    });

  /** Removes the sync values of this device. Its own observations stay. */
  const forget = () => {
    for (const key of [
      STORAGE_SYNC_STATE_KEY,
      STORAGE_SYNC_CONFLICTS_KEY,
      STORAGE_SHARED_CHART_KEY,
      STORAGE_SHARED_READ_KEY,
      STORAGE_LAST_SYNC_AT_KEY,
    ]) {
      removeStorage(key);
    }
    log({ kind: 'left' });
  };

  /**
   * True when the days of this device go to a vault. The key store knows more than this tab:
   * another tab can turn on the sync. When it does not load, an earlier sync tells enough.
   */
  const isShared = (): Promise<boolean> =>
    services()
      .then(({ keyStore }) => keyStore.load())
      .then(
        record => record?.role === 'owner',
        () => data.lastSyncDate() !== null
      );

  /**
   * Null when the next sync deletes in the vault the days that this device deletes. Without the
   * vault content of an earlier sync, it would be a first sync, and those days would come back.
   */
  const prepareSharedDelete = async (): Promise<DeleteRefusal | null> =>
    storedState()?.base ? null : refusalOf(await syncNow());

  /** True when the last vault content that this device knows has the days of this device. */
  const vaultHasDays = () => {
    const base = storedState()?.base;
    return (
      !!base && sameUserDays(toObservationInputs(base).map(toObservation), data.observations())
    );
  };

  /**
   * Sends the last changes of this device, then takes it out of the vault. Null when the device is
   * out and the vault has its days.
   */
  const leave = async (): Promise<DeleteRefusal | null> => {
    const outcome = await syncNow();
    const out = outcome.status === 'error' && isOutOfVault(outcome.error);
    const refusal = refusalOf(outcome);
    if (refusal && !out) return refusal;
    try {
      return await withSync(async ({ relay, keyStore }) => {
        const record = await keyStore.load();
        if (!record) return null;
        // A change after the sync: this device must send it first
        if (!out && !vaultHasDays()) return { held: 'otherTab' };
        const { leaveVault } = await import('../../sync/membership');
        await leaveVault(relay, keyStore, record);
        // Another tab can also save a day while the device leaves
        const sent = vaultHasDays();
        forget();
        return sent ? null : { unsent: true };
      });
    } catch (error) {
      return { failure: failureOf(error) };
    }
  };

  onSettled(() => {
    void syncNow();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastStart >= VISIBLE_SYNC_INTERVAL_MS) void syncNow();
    };
    const onOnline = () => void syncNow();
    const onStorage = (event: StorageEvent) => {
      const watched = [
        STORAGE_SYNC_CONFLICTS_KEY,
        STORAGE_SHARED_CHART_KEY,
        STORAGE_LAST_SYNC_AT_KEY,
        STORAGE_SYNC_ACTIVITY_KEY,
      ];
      if (event.key === null || watched.includes(event.key)) readStored();
    };
    // The state and the observations no longer agree: the next sync must be a first sync
    const stopFailures = onStorageFailure(key => {
      if (key === STORAGE_OBSERVATIONS_KEY || key === STORAGE_SYNC_STATE_KEY)
        removeStorage(STORAGE_SYNC_STATE_KEY);
    });
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('storage', onStorage);
    return () => {
      stopFailures();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('storage', onStorage);
      clearTimeout(timer);
    };
  });

  // A change on this device syncs after a wait. A change from a sync does not, and does not stop
  // the wait of an earlier change.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = true;
  createEffect(
    () => data.observations(),
    () => {
      if (first) {
        first = false;
        return;
      }
      if (appliedBySync) {
        appliedBySync = false;
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => void syncNow(), CHANGE_SYNC_DELAY_MS);
    }
  );

  return {
    services,
    syncNow,
    withSync,
    forget,
    isShared,
    prepareSharedDelete,
    leave,
    resolveConflict,
    log,
    lastError,
    held,
    hasRecord,
    failures,
    lastSyncedAt,
    conflicts,
    sharedDays,
    activity,
    question,
  };
}
