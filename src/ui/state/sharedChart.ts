import { isUserObservation } from '../../domain/backupReminder';
import { toObservation } from '../../domain/storedObservations';
import { sameUserDays } from '../../domain/sync/engine';
import { parseSyncState } from '../../domain/sync/syncStorage';
import { toObservationInputs } from '../../domain/sync/vaultContent';
import type { DeviceRecord } from '../../sync/keyStore';
import { readStorage, removeStorage } from '../../utils/storage';
import {
  STORAGE_LAST_SYNC_AT_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../utils/storageKeys';
import { failureOf, isOutOfVault } from '../../utils/syncFailure';
import type { SyncFailure } from '../../utils/syncFailure';
import type { CycleData } from './cycleData';
import { heldOf } from './sync';
import type { Sync, SyncHeld, SyncOutcome, SyncServices } from './sync';

export type SharedChart = ReturnType<typeof createSharedChart>;

/** What a way into a synced chart gives. A new vault and a recovery also give a recovery code. */
export interface Entry {
  record: DeviceRecord;
  code?: string;
}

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

/**
 * The ways of this device into a synced chart and out of it. Each way changes the record in the sync
 * lock, so no sync runs at the same time. After a failed way out, the device still syncs. After a
 * failed way in, the demo days are gone, and a recovery can already have its record.
 */
export function createSharedChart(
  data: Pick<CycleData, 'observations' | 'applySyncedObservations' | 'lastSyncDate'>,
  sync: Pick<Sync, 'services' | 'syncNow' | 'withSync' | 'log'>
) {
  /** The demo days must not go to the chart. Throws when the browser refuses the write. */
  const removeDemoDays = () => {
    const list = data.observations();
    const kept = list.filter(isUserObservation);
    if (kept.length === list.length) return;
    if (!data.applySyncedObservations(kept, false))
      throw new Error('The browser refused the write');
  };

  /**
   * Runs one way into a chart, then syncs. A device that already has a record, for example from
   * another tab, keeps it: `already` is then true and `make` does not run.
   */
  const enter = async (
    make: (services: SyncServices) => Promise<Entry>,
    joins: boolean
  ): Promise<Entry & { already: boolean }> => {
    const entry = await sync.withSync(async services => {
      const record = await services.keyStore.load();
      if (record) return { record, already: true };
      removeDemoDays();
      const made = await make(services);
      if (joins) sync.log({ kind: 'joined' });
      return { ...made, already: false };
    });
    void sync.syncNow();
    return entry;
  };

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
    sync.log({ kind: 'left' });
  };

  /** True when the last vault content that this device knows has the days of this device. */
  const vaultHasDays = () => {
    const base = storedState()?.base;
    return (
      !!base && sameUserDays(toObservationInputs(base).map(toObservation), data.observations())
    );
  };

  const record = () => sync.services().then(({ keyStore }) => keyStore.load());

  return {
    /** The record of this device, from the key store: another tab can enter or leave. */
    record,

    /** Makes a new chart from the days of this device. */
    turnOn: (name: string) =>
      enter(async ({ relay, keyStore }) => {
        const { createVault } = await import('../../sync/deviceVault');
        const made = await createVault(relay, keyStore, name);
        return { record: made.record, code: made.recoveryCode };
      }, false),

    /** Joins the chart of a recovery code. */
    recover: (typed: string, name: string) =>
      enter(async ({ relay, keyStore }) => {
        const { recoverWithCode } = await import('../../sync/membership');
        const made = await recoverWithCode(relay, keyStore, typed, name);
        return { record: made.record, code: made.recoveryCode };
      }, true),

    /** Joins the chart of an invitation. `save` reads the chart and saves its record. */
    join: (save: (services: SyncServices) => Promise<DeviceRecord>) =>
      enter(async services => ({ record: await save(services) }), true),

    /** Stops the sync on this device. The chart stays, and still lists this device. */
    turnOff: () =>
      sync.withSync(async ({ keyStore }) => {
        await keyStore.clear();
        forget();
      }),

    /** Deletes the chart from the relay, for all its devices. */
    deleteFromServer: () =>
      sync.withSync(async ({ relay, keyStore }) => {
        const { deleteSharedVault } = await import('../../sync/membership');
        await deleteSharedVault(relay, keyStore, (await keyStore.load()) as DeviceRecord);
        forget();
      }),

    /**
     * True when the days of this device go to a chart. When the key store does not load, an
     * earlier sync tells enough.
     */
    isShared: (): Promise<boolean> =>
      record().then(
        found => found?.role === 'owner',
        () => data.lastSyncDate() !== null
      ),

    /**
     * Null when the next sync deletes in the vault the days that this device deletes. Without the
     * vault content of an earlier sync, it would be a first sync, and those days would come back.
     */
    prepareDelete: async (): Promise<DeleteRefusal | null> =>
      storedState()?.base ? null : refusalOf(await sync.syncNow()),

    /**
     * Sends the last changes of this device, then takes it out of the vault. Null when the device
     * is out and the vault has its days.
     */
    leave: async (): Promise<DeleteRefusal | null> => {
      const outcome = await sync.syncNow();
      const out = outcome.status === 'error' && isOutOfVault(outcome.error);
      const refusal = refusalOf(outcome);
      if (refusal && !out) return refusal;
      try {
        return await sync.withSync(async ({ relay, keyStore }) => {
          const current = await keyStore.load();
          if (!current) return null;
          // A change after the sync: this device must send it first
          if (!out && !vaultHasDays()) return { held: 'otherTab' };
          const { leaveVault } = await import('../../sync/membership');
          await leaveVault(relay, keyStore, current);
          // Another tab can also save a day while the device leaves
          const sent = vaultHasDays();
          forget();
          return sent ? null : { unsent: true };
        });
      } catch (error) {
        return { failure: failureOf(error) };
      }
    },
  };
}
