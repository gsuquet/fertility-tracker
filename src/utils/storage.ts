/**
 * Safe wrappers around localStorage. Storage can be missing, full or blocked
 * (private browsing, disabled cookies); every helper then fails quietly.
 *
 * With the app lock, the values of the app are encrypted in localStorage. The page keeps them
 * in memory after the unlock, and writes each change encrypted in the background.
 */
import { isSealed, openValue, parseLockRecord, sealValue, sealedLength } from '../domain/appLock';
import type { LockRecord } from '../domain/appLock';
import * as storageKeys from './storageKeys';

/** The keys that stay readable with the lock: the lock screen needs them. */
const OPEN_KEYS = new Set<string>([
  storageKeys.STORAGE_LANGUAGE_KEY,
  storageKeys.STORAGE_THEME_KEY,
  storageKeys.STORAGE_LOCK_KEY,
]);
const LOCKED_KEYS = new Set<string>(Object.values(storageKeys).filter(key => !OPEN_KEYS.has(key)));

interface LockedValues {
  key: CryptoKey;
  /** The wrapped key of the lock record: it tells one lock from another. */
  id: string;
  values: Map<string, string>;
  /** The length of each encrypted value that is not in localStorage yet. */
  pending: Map<string, number>;
  /** The keys whose last encrypted write failed. */
  failed: Set<string>;
  writes: Promise<void>;
}

let locked: LockedValues | null = null;

const isLocked = (key: string): boolean => locked !== null && LOCKED_KEYS.has(key);

const rawRead = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const rawWrite = (key: string, value: string): boolean => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // Storage unavailable or full: keep the value in memory only.
    return false;
  }
};

/** False after another tab turned the lock off or changed it: this key must not encrypt more. */
const isCurrent = (state: LockedValues): boolean =>
  parseLockRecord(rawRead(storageKeys.STORAGE_LOCK_KEY))?.key === state.id;

/** The key of a short test write. It holds no data. */
const ROOM_KEY = 'fertility_tracker_room';

/** True when localStorage has room for the encrypted values that are not written yet. */
const hasRoom = (pending: Map<string, number>): boolean => {
  let growth = 0;
  for (const [key, length] of pending) {
    const raw = rawRead(key);
    growth += Math.max(0, length - (raw === null ? -key.length : raw.length));
  }
  if (growth === 0) return true;
  const fits = rawWrite(ROOM_KEY, ' '.repeat(growth));
  removeStorage(ROOM_KEY);
  return fits;
};

type FailureListener = (key: string) => void;
const failureListeners = new Set<FailureListener>();

/** Calls the listener when an encrypted write fails after `writeStorage` gave true. */
export const onStorageFailure = (listener: FailureListener): (() => void) => {
  failureListeners.add(listener);
  return () => failureListeners.delete(listener);
};

/** Writes the value of the key encrypted, after the writes before it. */
const persist = (state: LockedValues, key: string) => {
  state.writes = state.writes.then(async () => {
    const value = state.values.get(key);
    if (value === undefined) return;
    const sealed = await sealValue(state.key, key, value).catch(() => null);
    // A later change of the key writes its own value. A closed lock writes nothing.
    if (state.values.get(key) !== value || locked !== state) return;
    state.pending.delete(key);
    if (sealed !== null && isCurrent(state) && rawWrite(key, sealed)) {
      state.failed.delete(key);
      return;
    }
    state.failed.add(key);
    // A turn-on that does not fit leaves the plain value: nothing is lost
    if (rawRead(key) === value) return;
    for (const listener of failureListeners) listener(key);
  });
};

/** Returns the stored value, or null when the key is absent or storage is unavailable. */
export const readStorage = (key: string): string | null =>
  isLocked(key) ? ((locked as LockedValues).values.get(key) ?? null) : rawRead(key);

/**
 * Stores a value. Returns false when storage is unavailable or full: the stored value then does
 * not change. With the lock, the encrypted write comes a moment later, so this function makes
 * sure first that the encrypted value has room.
 */
export const writeStorage = (key: string, value: string): boolean => {
  if (!isLocked(key)) return rawWrite(key, value);
  const state = locked as LockedValues;
  const pending = new Map(state.pending).set(key, sealedLength(value));
  if (!hasRoom(pending)) return false;
  state.pending = pending;
  state.values.set(key, value);
  persist(state, key);
  return true;
};

/**
 * Asks the browser not to evict the stored data (`navigator.storage.persist()`).
 * Resolves to false when the API is missing, the browser refuses or the call fails.
 */
export const requestPersistentStorage = async (): Promise<boolean> => {
  try {
    return (await navigator.storage?.persist?.()) === true;
  } catch {
    return false;
  }
};

/** Removes a value. Does nothing when storage is unavailable. */
export const removeStorage = (key: string): void => {
  if (isLocked(key)) {
    const state = locked as LockedValues;
    state.values.delete(key);
    state.pending.delete(key);
    state.failed.delete(key);
  }
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage unavailable: nothing to remove.
  }
};

/** Another tab wrote an encrypted value: this tab gets it as a plain value. */
const onStorage = (event: StorageEvent) => {
  // The listener is on only with the lock
  const state = locked as LockedValues;
  const key = event.key;
  if (key === null) {
    state.values.clear();
    return;
  }
  if (!LOCKED_KEYS.has(key)) return;
  if (!isSealed(event.newValue)) {
    if (event.newValue === null) state.values.delete(key);
    return;
  }
  // The listeners of the app run with the plain value of the event below
  event.stopImmediatePropagation();
  void openValue(state.key, key, event.newValue).then(value => {
    if (value === null || locked !== state) return;
    state.values.set(key, value);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
  });
};

/**
 * Reads the values of the app with the storage key of the lock. A plain value, left by a turn-on
 * that did not finish, is encrypted again. Call it before the app reads the storage. It gives
 * - `stale` when another tab turned the lock off or changed it: nothing is open, and nothing
 *   changed in the storage;
 * - `partial` when a value stays plain, because the storage is full.
 */
export async function openLockedStorage(
  key: CryptoKey,
  record: LockRecord
): Promise<'open' | 'partial' | 'stale'> {
  const state: LockedValues = {
    key,
    id: record.key,
    values: new Map(),
    pending: new Map(),
    failed: new Set(),
    writes: Promise.resolve(),
  };
  const plain: string[] = [];
  for (const name of LOCKED_KEYS) {
    const raw = rawRead(name);
    if (raw === null) continue;
    const value = isSealed(raw) ? await openValue(key, name, raw) : raw;
    if (value === null) continue;
    state.values.set(name, value);
    if (!isSealed(raw)) plain.push(name);
  }
  if (!isCurrent(state)) return 'stale';
  // A second add of the same listener does nothing
  window.addEventListener('storage', onStorage);
  locked = state;
  for (const name of plain) persist(state, name);
  await state.writes;
  if (!isCurrent(state)) {
    stopLock();
    return 'stale';
  }
  return state.failed.size > 0 ? 'partial' : 'open';
}

const stopLock = () => {
  locked = null;
  window.removeEventListener('storage', onStorage);
};

/**
 * Writes the values plain again and stops the encryption: the lock is turned off. When the
 * browser refuses a value, it encrypts the values again and fails: the lock stays on.
 */
export async function closeLockedStorage(): Promise<void> {
  const state = locked;
  if (state === null) return;
  await state.writes;
  // Another tab turned the lock off: it wrote the values already
  if (isCurrent(state)) {
    const names = [...state.values.keys()];
    if (!names.every(name => rawWrite(name, state.values.get(name) as string))) {
      for (const name of names) persist(state, name);
      await state.writes;
      throw new Error('The storage is full');
    }
  }
  stopLock();
}

/** Waits for the encrypted writes. False when the last write of a key failed. */
export const flushStorage = async (): Promise<boolean> => {
  const state = locked;
  await state?.writes;
  return !state?.failed.size;
};

/**
 * Encrypts a text that is not in localStorage, with the storage key of the lock. Null without
 * the lock. It fails when another tab turned the lock off or changed it.
 */
export async function sealText(name: string, text: string): Promise<string | null> {
  const state = locked;
  if (state === null) {
    // A tab from before the lock must not write plain text
    if (parseLockRecord(rawRead(storageKeys.STORAGE_LOCK_KEY))) throw new Error('Locked');
    return null;
  }
  if (!isCurrent(state)) throw new Error('The lock changed');
  return sealValue(state.key, name, text);
}

/** The text of `sealText()`, or null without the key of the lock. */
export const openText = async (name: string, sealed: string): Promise<string | null> =>
  locked === null ? null : openValue(locked.key, name, sealed);
