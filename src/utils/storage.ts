/**
 * Safe wrappers around localStorage. Storage can be missing, full or blocked
 * (private browsing, disabled cookies); every helper then fails quietly.
 *
 * With the app lock, the values of the app are encrypted in localStorage. The page keeps them
 * in memory after the unlock, and writes each change encrypted in the background.
 */
import { isSealed, openValue, sealValue } from '../domain/appLock';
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
  values: Map<string, string>;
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

/** Writes the value of the key encrypted, after the writes before it. */
const persist = (state: LockedValues, key: string) => {
  state.writes = state.writes.then(async () => {
    const value = state.values.get(key);
    if (value === undefined) return;
    const sealed = await sealValue(state.key, key, value);
    // A later change of the key writes its own value
    if (state.values.get(key) === value) rawWrite(key, sealed);
  });
};

/** Returns the stored value, or null when the key is absent or storage is unavailable. */
export const readStorage = (key: string): string | null =>
  isLocked(key) ? ((locked as LockedValues).values.get(key) ?? null) : rawRead(key);

/**
 * Stores a value. Returns false when storage is unavailable or full. With the lock, the
 * encrypted write comes a moment later, and its failure keeps the value in memory only.
 */
export const writeStorage = (key: string, value: string): boolean => {
  if (!isLocked(key)) return rawWrite(key, value);
  const state = locked as LockedValues;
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
  if (isLocked(key)) (locked as LockedValues).values.delete(key);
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
 * that did not finish, is encrypted again. Call it before the app reads the storage.
 */
export async function openLockedStorage(key: CryptoKey): Promise<void> {
  const state: LockedValues = { key, values: new Map(), writes: Promise.resolve() };
  const plain: string[] = [];
  for (const name of LOCKED_KEYS) {
    const raw = rawRead(name);
    if (raw === null) continue;
    const value = isSealed(raw) ? await openValue(key, name, raw) : raw;
    if (value === null) continue;
    state.values.set(name, value);
    if (!isSealed(raw)) plain.push(name);
  }
  // A second add of the same listener does nothing
  window.addEventListener('storage', onStorage);
  locked = state;
  for (const name of plain) persist(state, name);
  await state.writes;
}

/** Writes the values plain again and stops the encryption: the lock is turned off. */
export async function closeLockedStorage(): Promise<void> {
  const state = locked;
  if (state === null) return;
  await state.writes;
  for (const [name, value] of state.values) rawWrite(name, value);
  locked = null;
  window.removeEventListener('storage', onStorage);
}

/** Resolves when each encrypted write is in the storage. */
export const flushStorage = (): Promise<void> => locked?.writes ?? Promise.resolve();
