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

export type AppLock = ReturnType<typeof createAppLock>;

export const readLockRecord = (): LockRecord | null =>
  parseLockRecord(readStorage(STORAGE_LOCK_KEY));

/** Locks the app: the page starts again with the lock screen, after the last encrypted write. */
export async function lockNow(): Promise<void> {
  await flushStorage();
  window.location.reload();
}

/**
 * The app lock of Settings. The page is unlocked when the app runs: the lock screen came first.
 * The app locks after the chosen minutes in the background, and when another tab changes the lock.
 */
export function createAppLock() {
  const [record, setRecord] = createSignal(readLockRecord());
  const save = (next: LockRecord) => {
    writeStorage(STORAGE_LOCK_KEY, JSON.stringify(next));
    setRecord(next);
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
      // The record comes first: a turn-on that stops halfway ends at the next unlock
      save(next);
      await openLockedStorage(key);
    },
    /** Writes the values plain again, then deletes the record. */
    async turnOff() {
      await closeLockedStorage();
      removeStorage(STORAGE_LOCK_KEY);
      setRecord(null);
    },
    /**
     * Adds a passkey that unlocks the app with Face ID or a fingerprint. The passcode comes
     * first: the passkey wraps the storage key that the passcode unwraps.
     */
    async addPasskey(passcode: string, name: string): Promise<'added' | 'passcode' | 'device'> {
      const current = record() as LockRecord;
      const raw = await unlockBytes(current, passcode);
      if (!raw) return 'passcode';
      const made = await createPasskey(name);
      if (!made) return 'device';
      save(await withPasskey(current, raw, made));
      return 'added';
    },
    /** The passcode alone unlocks again. The passkey stays on the device, unused. */
    removePasskey() {
      save(withoutPasskey(record() as LockRecord));
    },
    setAfter(after: LockAfter) {
      const current = record();
      if (current) save({ ...current, after });
    },
    lockNow,
  };
}
