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

/** The time between two checks of an open page. One long timer would stop while a computer sleeps. */
export const IDLE_CHECK_MS = 10_000;
/** The events of a person who uses the page. A screen reader can send a click without a pointer. */
const USE_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'click', 'input'] as const;
const USE_OPTIONS = { capture: true, passive: true };

export const readLockRecord = (): LockRecord | null =>
  parseLockRecord(readStorage(STORAGE_LOCK_KEY));

/** The sync record, or null in a browser that blocks IndexedDB: the lock works without it. */
const syncRecordOf = (keyStore: KeyStore) =>
  keyStore.load().catch((error: unknown) => {
    if (error instanceof Error && error.name === STORAGE_BLOCKED) return null;
    throw error;
  });

/**
 * The app lock of Settings. The page is unlocked when the app runs: the lock screen came first.
 * The app locks after the chosen minutes without use, and when another tab changes the lock.
 */
export function createAppLock(sync: Pick<Sync, 'withSync' | 'syncNow'>) {
  const [record, setRecord] = createSignal(readLockRecord());
  const beforeLock = new Set<() => void>();

  /** Locks the app: the page starts again with the lock screen, after the last encrypted write. */
  const lockNow = async () => {
    for (const keep of beforeLock) keep();
    await flushStorage();
    window.location.reload();
  };

  const save = (next: LockRecord) => {
    writeStorage(STORAGE_LOCK_KEY, JSON.stringify(next));
    setRecord(next);
  };

  /** Fails when another tab changed the lock: this tab must not write over the new record. */
  const checkSameLock = () => {
    if (readLockRecord()?.key !== record()?.key) throw new Error('The lock changed');
  };

  onSettled(() => {
    let usedAt = Date.now();
    const lockWhenIdle = () => {
      const lock = record();
      const idle = lock !== null && Date.now() - usedAt >= lock.after * 60_000;
      if (idle) void lockNow();
      return idle;
    };
    // The check comes first: after a sleep of the computer, a touch must not keep the app open
    const onUse = () => {
      if (!lockWhenIdle()) usedAt = Date.now();
    };
    const timer = setInterval(lockWhenIdle, IDLE_CHECK_MS);
    for (const type of USE_EVENTS) window.addEventListener(type, onUse, USE_OPTIONS);
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_LOCK_KEY) window.location.reload();
    };
    document.addEventListener('visibilitychange', onUse);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(timer);
      for (const type of USE_EVENTS) window.removeEventListener(type, onUse, USE_OPTIONS);
      document.removeEventListener('visibilitychange', onUse);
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
    /** Calls `keep` before the app locks. It gives a function that stops this. */
    onLock(keep: () => void) {
      beforeLock.add(keep);
      return () => void beforeLock.delete(keep);
    },
  };
}
