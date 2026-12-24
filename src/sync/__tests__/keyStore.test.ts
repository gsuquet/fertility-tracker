import { afterEach, describe, expect, it } from 'vitest';
import { createLock } from '../../domain/appLock';
import { closeLockedStorage, openLockedStorage } from '../../utils/storage';
import { STORAGE_LOCK_KEY } from '../../utils/storageKeys';
import { createFakeIndexedDb } from '../../test/fakeIndexedDb';
import { openKeyStore } from '../keyStore';
import type { DeviceRecord } from '../keyStore';

const record = (): DeviceRecord => ({
  vaultId: 'v',
  memberId: 'm',
  role: 'owner',
  token: 't',
  privateKey: {} as CryptoKey,
  publicKey: 'p',
  trustedSigningKey: 's',
  last: { counter: 1, digest: 'd' },
});

describe('key store', () => {
  afterEach(closeLockedStorage);

  it('saves, loads and clears the device record', async () => {
    const { factory, state, databases } = createFakeIndexedDb();
    const store = openKeyStore(factory);
    expect(await store.load()).toBeNull();
    const saved = record();
    await store.save(saved);
    expect(await store.load()).toEqual(saved);
    expect(databases.get('fertility-tracker-sync')?.get('device')?.get('current')).toEqual(saved);
    await store.clear();
    expect(await store.load()).toBeNull();
    // Each call closes its connection
    expect(state.closed).toBe(5);
  });

  it('gives the error of a failed open or a failed request', async () => {
    const { factory, state } = createFakeIndexedDb();
    const store = openKeyStore(factory);
    state.failNextOpen = true;
    await expect(store.load()).rejects.toThrow('Fake failure');
    await store.save(record());
    state.failNextRequest = true;
    await expect(store.load()).rejects.toThrow('Fake failure');
    state.failNextRequest = true;
    await expect(store.save(record())).rejects.toThrow('Fake failure');
    // A commit that aborts without an error event
    state.abortNextCommit = true;
    await expect(store.save(record())).rejects.toThrow('Aborted');
  });

  it('fails with StorageBlocked in a browser without IndexedDB or that blocks it', async () => {
    const blocked = { name: 'StorageBlocked' };
    const missing = openKeyStore(undefined);
    await expect(missing.load()).rejects.toMatchObject(blocked);
    await expect(missing.save(record())).rejects.toMatchObject(blocked);
    const throwing = openKeyStore({
      open: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    } as unknown as IDBFactory);
    await expect(throwing.load()).rejects.toMatchObject(blocked);
    await expect(throwing.clear()).rejects.toMatchObject(blocked);
    const failing = (name: string) =>
      openKeyStore({
        open: () => {
          const request = { error: new DOMException('No storage', name) } as {
            error: DOMException;
            onerror?: () => void;
          };
          queueMicrotask(() => request.onerror?.());
          return request;
        },
      } as unknown as IDBFactory);
    await expect(failing('InvalidStateError').load()).rejects.toMatchObject(blocked);
    await expect(failing('SecurityError').load()).rejects.toMatchObject(blocked);
    // Another failure of the open is an error
    await expect(failing('UnknownError').load()).rejects.toThrow('No storage');
  });

  it('uses the IndexedDB of the browser by default', () => {
    expect(() => openKeyStore()).not.toThrow();
  });

  it('keeps nothing but the device key readable with the app lock', async () => {
    const { factory, databases } = createFakeIndexedDb();
    const stored = () => databases.get('fertility-tracker-sync')?.get('device')?.get('current');
    const store = openKeyStore(factory);
    const secret = { ...record(), token: 'secret-token', vaultId: 'secret-vault' };
    await store.save(secret);
    const lock = await createLock('482913');
    localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(lock.record));
    // A page without the key of the lock saves nothing plain
    await expect(store.save(secret)).rejects.toThrow('Locked');
    await openLockedStorage(lock.key, lock.record);
    // The first load encrypts the plain record, and asks for a new token
    expect(await store.load()).toEqual({ ...secret, renewToken: true });
    expect(Object.keys(stored() as object).sort()).toEqual(['privateKey', 'sealed']);
    expect(JSON.stringify(stored())).not.toContain('secret-');
    expect(await store.load()).toEqual({ ...secret, renewToken: true });
    await store.save(secret);
    expect(JSON.stringify(stored())).not.toContain('secret-');
    expect(await store.load()).toEqual(secret);
    // The lock screen has no key
    await closeLockedStorage();
    await expect(store.load()).rejects.toThrow('The sync record is locked');
    await store.savePlain(secret);
    expect(stored()).toEqual(secret);
  });
});
