/** One sync of this device, from the check of its list to the saved state. */
import type { Observation, ObservationInput } from '../types/crms';
import { parseObservationData, serializeObservations } from '../domain/storageFormat';
import { keepEditsDuringSync, newSyncState, sameUserDays, syncOnce } from '../domain/sync/engine';
import type { SyncState, SyncedResult } from '../domain/sync/engine';
import { stampLocalChanges } from '../domain/sync/localChanges';
import { addConflicts } from '../domain/sync/merge';
import {
  parseConflicts,
  parseSyncState,
  sameSyncState,
  serializeConflicts,
  serializeSyncState,
} from '../domain/sync/syncStorage';
import { serializeVaultDays } from '../domain/sync/vaultContent';
import { getTodayStr } from '../utils/dateUtils';
import {
  flushStorage,
  onStorageFailure,
  readStorage,
  removeStorage,
  writeStorage,
} from '../utils/storage';
import {
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../utils/storageKeys';
import { checkStoredMark, distrustCount } from '../utils/syncTrust';
import { VaultError, openSession, renewToken, vaultStoreOf } from './deviceVault';
import type { DeviceRecord, KeyStore } from './keyStore';
import type { RelayClient } from './relayClient';

/** The observation store of the device. Only the store saves the observations. */
export interface ObservationStore {
  observations: () => Observation[];
  /** True when the browser refused the last save. */
  saveFailed: () => boolean;
  /** The stored text that this version cannot read. */
  recoveryData: () => string | null;
  /** Saves the days of a sync. False when the browser refused the write. */
  applySyncedObservations: (observations: ObservationInput[], changed: boolean) => boolean;
}

export interface RunInput {
  relay: RelayClient;
  keyStore: KeyStore;
  /** The record of the key store. Null for a device that does not sync. */
  record: DeviceRecord | null;
  store: ObservationStore;
  now: number;
  /** Asks the user before the sync deletes many days on this device. */
  confirmDeletions: (dates: string[]) => Promise<boolean>;
}

/** The end of one sync. */
export type SyncReport =
  /** The device does not sync. */
  | { status: 'off' }
  /** The list of this tab cannot sync now. The sync did not call the relay. */
  | { status: 'skipped'; reason: 'saveFailed' | 'recoveryData' | 'otherTab' }
  /** The user refused the deletions, or other devices changed the vault at each attempt. */
  | { status: 'cancelled' | 'busy' }
  | { status: 'error'; error: VaultError }
  /** The browser refused a write. The next sync does the work again. */
  | { status: 'notSaved' }
  /** A reader device has the shared chart. */
  | { status: 'read' }
  /** `received` counts the days that changed on this device, and `conflicts` the new conflicts. */
  | { status: 'synced'; received: number; conflicts: number };

/**
 * One sync for the device record. The caller runs one sync at a time. An error that does not come
 * from the vault, for example of the key store, rejects.
 */
export async function runSync(input: RunInput): Promise<SyncReport> {
  const { record } = input;
  if (!record) return { status: 'off' };
  // With the app lock, the browser can refuse an encrypted write after `writeStorage()` gave true
  let refused = false;
  const stop = onStorageFailure(key => {
    if (SAVED_KEYS.has(key)) refused = true;
  });
  try {
    const report =
      record.role === 'reader' ? await readShared(input, record) : await syncList(input, record);
    await flushStorage();
    return refused ? { status: 'notSaved' } : report;
  } catch (error) {
    if (error instanceof VaultError) return { status: 'error', error };
    throw error;
  } finally {
    stop();
  }
}

/** The keys that a sync writes. */
const SAVED_KEYS = new Set([
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
]);

/**
 * A reader device writes the days of the vault to the shared chart. It never merges them with the
 * observations of the device. After a failure, the shared chart stays.
 */
async function readShared(
  { relay, keyStore }: RunInput,
  record: DeviceRecord
): Promise<SyncReport> {
  const session = await openSession(relay, keyStore, record);
  // The own observations go nowhere: the read is not a sync, and the backup reminder stays
  const saved =
    writeStorage(STORAGE_SHARED_CHART_KEY, serializeVaultDays(session.days)) &&
    writeStorage(STORAGE_SHARED_READ_KEY, getTodayStr());
  return { status: saved ? 'read' : 'notSaved' };
}

/** Why the list of this tab cannot sync, or null. */
function skipReason(store: ObservationStore) {
  if (store.saveFailed()) return 'saveFailed';
  if (store.recoveryData() !== null) return 'recoveryData';
  // Another tab saved other observations: this tab gets them first, with the storage event
  return storedSameDays(store.observations()) ? null : 'otherTab';
}

/** True when the browser storage has the days of the list, in each format that the app reads. */
function storedSameDays(list: Observation[]): boolean {
  const stored = readStorage(STORAGE_OBSERVATIONS_KEY);
  if (stored === null || stored === serializeObservations(list)) return true;
  const data = parseObservationData(stored);
  // The sync must not write over records that this version cannot read
  return data !== null && data.droppedCount === 0 && sameUserDays(data.observations, list);
}

async function syncList(input: RunInput, record: DeviceRecord): Promise<SyncReport> {
  const { relay, keyStore, store, now, confirmDeletions } = input;
  const reason = skipReason(store);
  if (reason) return { status: 'skipped', reason };
  // A version without the sync wrote the list: the sync starts again as a first sync
  checkStoredMark(readStorage(STORAGE_OBSERVATIONS_KEY));
  const trust = distrustCount();
  const sent = store.observations();
  const stored = parseSyncState(readStorage(STORAGE_SYNC_STATE_KEY));
  // A state of another member, for example of an earlier vault, gives a first sync
  const first = stored?.member === record.memberId ? stored : newSyncState(record.memberId, sent);
  // The clocks of the local changes stay also when the relay fails, for example offline
  const stamped = stampLocalChanges(sent, first.local, first.clock, now);
  const state = { ...first, local: stamped.days, clock: stamped.clock };
  try {
    const result = await syncOnce({
      state,
      store: vaultStoreOf(relay, keyStore, await renewToken(relay, keyStore, record)),
      confirmDeletions,
    });
    if (result.status === 'synced') return saveResult(result, sent, stored, store);
    saveState(result.state);
    return { status: result.status };
  } catch (error) {
    if (error instanceof VaultError) saveState(state);
    throw error;
  } finally {
    // A list without its mark came during the sync: the state of the sync must not stay
    if (distrustCount() !== trust) removeStorage(STORAGE_SYNC_STATE_KEY);
  }
}

const saveState = (state: SyncState) =>
  writeStorage(STORAGE_SYNC_STATE_KEY, serializeSyncState(state));

/** Saves in the sequence of the sync rules: the observations, the state, then the conflicts. */
function saveResult(
  result: SyncedResult,
  sent: Observation[],
  stored: SyncState | null,
  store: ObservationStore
): SyncReport {
  const kept = keepEditsDuringSync(result, sent, store.observations());
  if (!store.applySyncedObservations(kept.observations, result.changed)) {
    return { status: 'notSaved' };
  }
  const unchanged = stored !== null && sameSyncState(stored, result.state);
  if (!unchanged && !saveState(result.state)) {
    // An old state would make the days of the vault look like local changes: a first sync is safe
    removeStorage(STORAGE_SYNC_STATE_KEY);
    return { status: 'notSaved' };
  }
  const conflicts = addConflicts(
    parseConflicts(readStorage(STORAGE_SYNC_CONFLICTS_KEY)),
    kept.conflicts
  );
  return writeStorage(STORAGE_SYNC_CONFLICTS_KEY, serializeConflicts(conflicts))
    ? {
        status: 'synced',
        received: result.changedDates.length,
        // The list keeps one conflict for each date: a new one can replace an old one
        conflicts: new Set(kept.conflicts.map(conflict => conflict.date)).size,
      }
    : { status: 'notSaved' };
}
