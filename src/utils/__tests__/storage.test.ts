import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { createLock, isSealed, openValue, sealValue } from '../../domain/appLock';
import {
  closeLockedStorage,
  flushStorage,
  openLockedStorage,
  readStorage,
  removeStorage,
  requestPersistentStorage,
  writeStorage,
} from '../storage';
import * as keys from '../storageKeys';

describe('storage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('writes, reads and removes a value', () => {
    expect(writeStorage('key', 'value')).toBe(true);
    expect(readStorage('key')).toBe('value');
    removeStorage('key');
    expect(readStorage('key')).toBeNull();
  });

  it('fails quietly when localStorage is not available', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readStorage('key')).toBeNull();
    expect(writeStorage('key', 'value')).toBe(false);
    expect(() => removeStorage('key')).not.toThrow();
  });

  it('asks the browser to keep the data and gives its answer', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('navigator', { storage: { persist } });
    await expect(requestPersistentStorage()).resolves.toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('gives false when the persistent storage API is missing', async () => {
    vi.stubGlobal('navigator', {});
    await expect(requestPersistentStorage()).resolves.toBe(false);
    vi.stubGlobal('navigator', { storage: {} });
    await expect(requestPersistentStorage()).resolves.toBe(false);
  });

  it('gives false when the browser refuses or fails', async () => {
    vi.stubGlobal('navigator', {
      storage: { persist: vi.fn().mockRejectedValue(new Error('no')) },
    });
    await expect(requestPersistentStorage()).resolves.toBe(false);
  });
});

describe('storage with the app lock', () => {
  const OBS = keys.STORAGE_OBSERVATIONS_KEY;
  const UNDO = keys.STORAGE_UNDO_KEY;
  const THEME = keys.STORAGE_THEME_KEY;
  let key: CryptoKey;

  beforeAll(async () => {
    ({ key } = await createLock('482913'));
  });
  afterEach(async () => {
    await closeLockedStorage();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('encrypts the values of the app, and keeps the open keys plain', async () => {
    localStorage.setItem(OBS, '[{"notes":"secret"}]');
    localStorage.setItem(THEME, 'dark');
    await openLockedStorage(key);
    // The plain value of a turn-on is encrypted at once
    expect(localStorage.getItem(OBS)).not.toContain('secret');
    expect(readStorage(OBS)).toBe('[{"notes":"secret"}]');
    expect(writeStorage(UNDO, '[1]')).toBe(true);
    expect(writeStorage(THEME, 'light')).toBe(true);
    expect(readStorage(UNDO)).toBe('[1]');
    await flushStorage();
    expect(isSealed(localStorage.getItem(UNDO))).toBe(true);
    expect(localStorage.getItem(THEME)).toBe('light');
    expect(await openValue(key, UNDO, localStorage.getItem(UNDO) as string)).toBe('[1]');
    // Another start reads the encrypted values with the key
    await closeLockedStorage();
    localStorage.setItem(UNDO, (await sealValue(key, UNDO, '[2]')) as string);
    localStorage.setItem(keys.STORAGE_SYNC_STATE_KEY, await sealValue(key, 'other', 'x'));
    await openLockedStorage(key);
    expect(readStorage(UNDO)).toBe('[2]');
    expect(readStorage(keys.STORAGE_SYNC_STATE_KEY)).toBeNull();
    expect(readStorage('not_of_the_app')).toBeNull();
  });

  it('writes only the last value, and no value after a remove', async () => {
    await openLockedStorage(key);
    writeStorage(UNDO, 'first');
    writeStorage(UNDO, 'second');
    writeStorage(OBS, 'gone');
    removeStorage(OBS);
    await flushStorage();
    expect(await openValue(key, UNDO, localStorage.getItem(UNDO) as string)).toBe('second');
    expect(localStorage.getItem(OBS)).toBeNull();
    expect(readStorage(OBS)).toBeNull();
  });

  it('writes the values plain again when the lock is turned off', async () => {
    await closeLockedStorage();
    await expect(flushStorage()).resolves.toBeUndefined();
    await openLockedStorage(key);
    writeStorage(OBS, '[3]');
    await closeLockedStorage();
    expect(localStorage.getItem(OBS)).toBe('[3]');
    expect(readStorage(OBS)).toBe('[3]');
  });

  it('gives the app the plain value of a write in another tab', async () => {
    await openLockedStorage(key);
    writeStorage(UNDO, 'kept');
    writeStorage(OBS, 'old');
    const heard: (string | null)[] = [];
    const listener = (event: StorageEvent) => heard.push(event.newValue);
    window.addEventListener('storage', listener);
    const send = (init: StorageEventInit) =>
      window.dispatchEvent(new StorageEvent('storage', init));
    send({ key: OBS, newValue: await sealValue(key, OBS, 'new') });
    await vi.waitFor(() => expect(heard).toEqual(['new']));
    expect(readStorage(OBS)).toBe('new');
    // A value that does not open, and an open key, change nothing
    send({ key: OBS, newValue: await sealValue(key, 'other', 'bad') });
    send({ key: THEME, newValue: 'dark' });
    send({ key: OBS, newValue: 'plain' });
    send({ key: UNDO, newValue: null });
    expect(readStorage(UNDO)).toBeNull();
    send({ key: null, newValue: null });
    expect(readStorage(OBS)).toBeNull();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(heard).toEqual(['new', 'dark', 'plain', null, null]);
    // A value that opens after the lock was turned off is dropped
    send({ key: OBS, newValue: await sealValue(key, OBS, 'late') });
    await closeLockedStorage();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(heard).toHaveLength(5);
    // Without the lock, the bridge listens no more
    send({ key: OBS, newValue: 'after' });
    expect(heard).toHaveLength(6);
    window.removeEventListener('storage', listener);
  });

  it('keeps the value in memory when the browser refuses the encrypted write', async () => {
    await openLockedStorage(key);
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    expect(writeStorage(OBS, 'value')).toBe(true);
    await flushStorage();
    expect(readStorage(OBS)).toBe('value');
  });
});
