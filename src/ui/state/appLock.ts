import { createSignal, onSettled } from 'solid-js';
import {
  createLock,
  parseLockRecord,
  unlockBytes,
  withPasskey,
  withoutPasskey,
} from '../../domain/appLock';
import { createPasskey } from '../../utils/passkey';
import type { LockAfter, LockRecord } from '../../domain/appLock';
import {
  closeLockedStorage,
  flushStorage,
  openLockedStorage,
  readStorage,
  removeStorage,
  writeStorage,
} from '../../utils/storage';
import { STORAGE_LOCK_KEY } from '../../utils/storageKeys';
import { STORAGE_BLOCKED } from '../../utils/syncFailure';
import type { KeyStore } from '../../sync/keyStore';
import type { Sync } from './sync';

export type AppLock = ReturnType<typeof createAppLock>;

export const readLockRecord = (): LockRecord | null =>
  parseLockRecord(readStorage(STORAGE_LOCK_KEY));

/** Locks the app: the page starts again with the lock screen, after the last encrypted write. */
export async function lockNow(): Promise<void> {
  await flushStorage();
  window.location.reload();
}

/** The sync record, or null in a browser that blocks IndexedDB: the lock works without it. */
const syncRecordOf = (keyStore: KeyStore) =>
  keyStore.load().catch((error: unknown) => {
    if (error instanceof Error && error.name === STORAGE_BLOCKED) return null;
    throw error;
  });

/**
 * The app lock of Settings. The page is unlocked when the app runs: the lock screen came first.
 * The app locks after the chosen minutes in the background, and when another tab changes the lock.
 */
export function createAppLock(sync: Pick<Sync, 'withSync' | 'syncNow'>) {
  const [record, setRecord] = createSignal(readLockRecord());
  const save = (next: LockRecord) => {
    writeStorage(STORAGE_LOCK_KEY, JSON.stringify(next));
    setRecord(next);
  };

  /** Fails when another tab changed the lock: this tab must not write over the new record. */
  const checkSameLock = () => {
    if (readLockRecord()?.key !== record()?.key) throw new Error('The lock changed');
  };

  onSettled(() => {
    let hiddenAt: number | null = null;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const lock = record();
      const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      if (lock && away >= lock.after * 60_000) void lockNow();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_LOCK_KEY) window.location.reload();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('storage', onStorage);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('storage', onStorage);
    };
  });

  return {
    record,
    /** Encrypts the values of the app with a new key of the passcode. */
    async turnOn(passcode: string) {
      const { record: next, key } = await createLock(passcode);
      // No sync of any tab runs at the same time: it could save its keys without encryption
      await sync.withSync(async ({ keyStore }) => {
        checkSameLock();
        await syncRecordOf(keyStore);
        try {
          // The record comes first: a turn-on that stops halfway ends at the next unlock
          writeStorage(STORAGE_LOCK_KEY, JSON.stringify(next));
          if ((await openLockedStorage(key, next)) !== 'open') throw new Error('Not encrypted');
          // With the lock on, this load encrypts the keys of the sync
          await syncRecordOf(keyStore);
        } catch (error) {
          await closeLockedStorage();
          removeStorage(STORAGE_LOCK_KEY);
          throw error;
        }
      });
      setRecord(next);
      // This sync replaces the access token that was on the disk without encryption
      void sync.syncNow();
    },
    /** Writes the values plain again, then deletes the record. */
    async turnOff() {
      await sync.withSync(async ({ keyStore }) => {
        checkSameLock();
        const device = await syncRecordOf(keyStore);
        if (device) await keyStore.savePlain(device);
        await closeLockedStorage();
        removeStorage(STORAGE_LOCK_KEY);
      });
      setRecord(null);
    },
    /**
     * Adds a passkey that unlocks the app with Face ID or a fingerprint. The passcode comes
     * first: the passkey wraps the storage key that the passcode unwraps.
     */
    async addPasskey(passcode: string, name: string): Promise<'added' | 'passcode' | 'device'> {
      checkSameLock();
      const current = record() as LockRecord;
      const raw = await unlockBytes(current, passcode);
      if (!raw) return 'passcode';
      const made = await createPasskey(name);
      if (!made) return 'device';
      const next = await withPasskey(current, raw, made);
      // Another tab may have changed the lock while the device asked for the face or finger
      checkSameLock();
      save(next);
      return 'added';
    },
    /** The passcode alone unlocks again. The passkey stays on the device, unused. */
    removePasskey() {
      const current = record() as LockRecord;
      if (readLockRecord()?.key === current.key) save(withoutPasskey(current));
    },
    setAfter(after: LockAfter) {
      const current = record();
      if (current && readLockRecord()?.key === current.key) save({ ...current, after });
    },
    lockNow,
  };
}
