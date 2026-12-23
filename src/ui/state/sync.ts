import { createEffect, createSignal, onSettled } from 'solid-js';
import { addActivity, parseActivity } from '../../domain/sync/activity';
import type { ActivityEntry } from '../../domain/sync/activity';
import { compareClocks } from '../../domain/sync/clock';
import type { SyncConflict } from '../../domain/sync/merge';
import { parseConflicts, serializeConflicts } from '../../domain/sync/syncStorage';
import { parseVaultDays, toObservationInputs } from '../../domain/sync/vaultContent';
import { serializeObservations } from '../../domain/storageFormat';
import type { VaultError } from '../../sync/deviceVault';
import type { KeyStore } from '../../sync/keyStore';
import type { RelayClient } from '../../sync/relayClient';
import type { ObservationInput } from '../../types/crms';
import { onStorageFailure, readStorage, removeStorage, writeStorage } from '../../utils/storage';
import {
  STORAGE_LAST_SYNC_AT_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SYNC_ACTIVITY_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../utils/storageKeys';
import { checkStoredMark, distrustCount } from '../../utils/syncTrust';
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

const storage = { read: readStorage, write: writeStorage, remove: removeStorage };

/** One sync at a time for all the tabs, when the browser has Web Locks. */
const withSyncLock = <T>(run: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request('fertility-tracker-sync', run) : run();

/** The end of one sync. `sent` is true when the vault has the changes of this device, or without a record. */
export interface SyncOutcome {
  sent: boolean;
  /** True when the device cannot sync its list: unreadable data or a refused save. */
  skipped: boolean;
  error: VaultError | null;
}

const NOT_SENT: SyncOutcome = { sent: false, skipped: false, error: null };
const SKIPPED: SyncOutcome = { sent: false, skipped: true, error: null };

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
    const next = addActivity(activity(), { at: Date.now(), ...entry });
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

  const syncNow = (): Promise<SyncOutcome> => {
    if (waiting) return waiting;
    const next = exclusive(async (): Promise<SyncOutcome> => {
      waiting = null;
      lastStart = Date.now();
      try {
        const { runner, relay, keyStore } = await services();
        const record = await keyStore.load();
        try {
          // A reader device only reads the shared chart
          if (record?.role === 'reader') {
            const shared = await runner.readShared(relay, keyStore, record, storage);
            endSync(shared.error);
            if (shared.saved && !shared.error) {
              saveSyncTime();
              log({ kind: 'read' });
            }
            return { sent: shared.error === null, skipped: false, error: shared.error };
          }
          // The list of this tab cannot sync: a refused save, or data that is not readable
          if (data.saveFailed() || data.recoveryData() !== null) return SKIPPED;
          const sent = data.observations();
          // Another tab saved other observations: this tab gets them first, with the storage event
          const stored = readStorage(STORAGE_OBSERVATIONS_KEY);
          if (stored !== null && stored !== serializeObservations(sent)) return NOT_SENT;
          // A version without the sync wrote the list: the sync starts again as a first sync
          checkStoredMark(stored);
          const trust = distrustCount();
          const before = storedConflicts().length;
          const result = await runner.runSync({
            relay,
            keyStore,
            storage,
            observations: sent,
            observationsMissing: false,
            recoveryData: false,
            saveFailed: false,
            now: Date.now(),
            confirmDeletions,
          });
          const saved = runner.finishSync(result, {
            storage,
            sent,
            current: data.observations(),
            applyObservations: (observations, changed) => {
              appliedBySync = changed;
              const ok = data.applySyncedObservations(observations, changed);
              if (!ok) appliedBySync = false;
              return ok;
            },
          });
          endSync(result.status === 'error' ? result.error : null);
          // A list without its mark came during the sync: the state of the sync must not stay
          if (distrustCount() !== trust) removeStorage(STORAGE_SYNC_STATE_KEY);
          if (saved && result.status === 'synced') {
            data.markSynced();
            saveSyncTime();
            const lost = storedConflicts().length - before;
            if (result.changedDates.length)
              log({ kind: 'received', n: result.changedDates.length });
            if (lost > 0) log({ kind: 'conflict', n: lost });
            if (!result.changedDates.length && lost <= 0) log({ kind: 'synced' });
          }
          return {
            sent: result.status === 'synced' || result.status === 'off',
            skipped: result.status === 'skipped',
            error: result.status === 'error' ? result.error : null,
          };
        } finally {
          setHasRecord(record !== null);
        }
      } catch {
        // The key store or the code did not load: the next event loads it again
        loaded = null;
        return NOT_SENT;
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
          if (record === null) endSync(null);
        }
      }
    });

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
    resolveConflict,
    log,
    lastError,
    hasRecord,
    failures,
    lastSyncedAt,
    conflicts,
    sharedDays,
    activity,
    question,
  };
}
