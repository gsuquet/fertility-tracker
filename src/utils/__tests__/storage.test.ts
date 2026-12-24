import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { createLock, isSealed, openValue, sealValue } from '../../domain/appLock';
import type { LockRecord } from '../../domain/appLock';
import { limitStorage } from '../../test/storageQuota';
import {
  closeLockedStorage,
  flushStorage,
  onStorageFailure,
  openLockedStorage,
  openText,
  readStorage,
  removeStorage,
  requestPersistentStorage,
  sealText,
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
  const LOCK = keys.STORAGE_LOCK_KEY;
  let key: CryptoKey;
  let record: LockRecord;
  const open = () => {
    localStorage.setItem(LOCK, JSON.stringify(record));
    return openLockedStorage(key, record);
  };

  beforeAll(async () => {
    ({ key, record } = await createLock('482913'));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await closeLockedStorage();
    localStorage.clear();
  });

  it('encrypts the values of the app, and keeps the open keys plain', async () => {
    localStorage.setItem(OBS, '[{"notes":"secret"}]');
    localStorage.setItem(THEME, 'dark');
    await open();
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
    await open();
    expect(readStorage(UNDO)).toBe('[2]');
    expect(readStorage(keys.STORAGE_SYNC_STATE_KEY)).toBeNull();
    expect(readStorage('not_of_the_app')).toBeNull();
  });

  it('writes only the last value, and no value after a remove', async () => {
    await open();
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
    await expect(flushStorage()).resolves.toBe(true);
    await open();
    writeStorage(OBS, '[3]');
    await closeLockedStorage();
    expect(localStorage.getItem(OBS)).toBe('[3]');
    expect(readStorage(OBS)).toBe('[3]');
  });

  it('gives the app the plain value of a write in another tab', async () => {
    await open();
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

  it('refuses a value whose encrypted text has no room, and keeps the old one', async () => {
    await open();
    expect(writeStorage(OBS, 'old')).toBe(true);
    await flushStorage();
    const full = limitStorage(100);
    expect(writeStorage(OBS, 'x'.repeat(200))).toBe(false);
    expect(readStorage(OBS)).toBe('old');
    // Each value fits alone. The second one counts the room of the first, which is not written yet.
    expect(writeStorage(OBS, 'x'.repeat(50))).toBe(true);
    expect(writeStorage(UNDO, 'y'.repeat(20))).toBe(false);
    expect(await flushStorage()).toBe(true);
    expect(writeStorage(OBS, 'short')).toBe(true);
    expect(await flushStorage()).toBe(true);
    full.mockRestore();
    expect(await openValue(key, OBS, localStorage.getItem(OBS) as string)).toBe('short');
    expect(localStorage.getItem('fertility_tracker_room')).toBeNull();
  });

  it('reports a write that fails later, and still does the writes after it', async () => {
    await open();
    const failed: string[] = [];
    const stop = onStorageFailure(name => failed.push(name));
    writeStorage(OBS, 'one');
    // Another tab fills the storage between the check and the encrypted write
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    expect(await flushStorage()).toBe(false);
    expect(failed).toEqual([OBS]);
    expect(readStorage(OBS)).toBe('one');
    full.mockRestore();
    vi.spyOn(crypto.subtle, 'encrypt').mockRejectedValueOnce(new Error('no'));
    writeStorage(UNDO, 'two');
    writeStorage(OBS, 'three');
    expect(await flushStorage()).toBe(false);
    expect(failed).toEqual([OBS, UNDO]);
    expect(await openValue(key, OBS, localStorage.getItem(OBS) as string)).toBe('three');
    stop();
    writeStorage(UNDO, 'four');
    expect(await flushStorage()).toBe(true);
  });

  it('tells when a turn-on leaves a plain value, without a report of lost data', async () => {
    localStorage.setItem(OBS, 'x'.repeat(50));
    localStorage.setItem(LOCK, JSON.stringify(record));
    const failed = vi.fn();
    const stop = onStorageFailure(failed);
    limitStorage(10);
    expect(await openLockedStorage(key, record)).toBe('partial');
    expect(localStorage.getItem(OBS)).toBe('x'.repeat(50));
    expect(failed).not.toHaveBeenCalled();
    stop();
  });

  it('opens nothing after another tab turned the lock off or changed it', async () => {
    localStorage.setItem(OBS, 'plain');
    expect(await openLockedStorage(key, record)).toBe('stale');
    const other = await createLock('another passcode');
    localStorage.setItem(LOCK, JSON.stringify(other.record));
    expect(await openLockedStorage(key, record)).toBe('stale');
    expect(localStorage.getItem(OBS)).toBe('plain');
    expect(readStorage(OBS)).toBe('plain');
    // The lock goes while the values are encrypted
    localStorage.setItem(LOCK, JSON.stringify(record));
    const opening = openLockedStorage(key, record);
    localStorage.removeItem(LOCK);
    expect(await opening).toBe('stale');
    expect(localStorage.getItem(OBS)).toBe('plain');
    expect(await flushStorage()).toBe(true);
  });

  it('never encrypts over the plain values of a lock that another tab turned off', async () => {
    await open();
    writeStorage(OBS, 'mine');
    localStorage.setItem(OBS, 'plain');
    localStorage.removeItem(LOCK);
    expect(await flushStorage()).toBe(false);
    expect(localStorage.getItem(OBS)).toBe('plain');
    await closeLockedStorage();
    expect(localStorage.getItem(OBS)).toBe('plain');
  });

  it('keeps the lock on when the plain values do not fit', async () => {
    await open();
    writeStorage(OBS, 'a');
    writeStorage(UNDO, 'b');
    await flushStorage();
    const setItem = localStorage.setItem.bind(localStorage);
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation((name, value) => {
      if (value === 'b') throw new DOMException('Full', 'QuotaExceededError');
      setItem(name, value);
    });
    await expect(closeLockedStorage()).rejects.toThrow('The storage is full');
    expect(isSealed(localStorage.getItem(OBS))).toBe(true);
    expect(isSealed(localStorage.getItem(UNDO))).toBe(true);
    expect(readStorage(OBS)).toBe('a');
    full.mockRestore();
  });

  it('encrypts a text for another storage with the key of the lock', async () => {
    expect(await sealText('sync', 'token')).toBeNull();
    await open();
    const sealed = (await sealText('sync', 'token')) as string;
    expect(sealed).not.toContain('token');
    expect(await openText('sync', sealed)).toBe('token');
    expect(await openText('other', sealed)).toBeNull();
    // Another tab turned the lock off
    localStorage.removeItem(LOCK);
    await expect(sealText('sync', 'token')).rejects.toThrow('The lock changed');
    await closeLockedStorage();
    expect(await openText('sync', sealed)).toBeNull();
    // Another tab turned a lock on
    localStorage.setItem(LOCK, JSON.stringify(record));
    await expect(sealText('sync', 'token')).rejects.toThrow('Locked');
  });
});
