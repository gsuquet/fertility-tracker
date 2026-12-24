import { createRoot, flush } from 'solid-js';
import { createLock, isSealed } from '../../../domain/appLock';
import { closeLockedStorage, readStorage, writeStorage } from '../../../utils/storage';
import { STORAGE_LOCK_KEY, STORAGE_OBSERVATIONS_KEY } from '../../../utils/storageKeys';
import { installFakePasskeys, removeFakePasskeys } from '../../../test/fakePasskeys';
import { createFakeIndexedDb } from '../../../test/fakeIndexedDb';
import { createRelayHarness } from '../../../test/relayHarness';
import { limitStorage } from '../../../test/storageQuota';
import { createVault, openSession } from '../../../sync/deviceVault';
import { openKeyStore } from '../../../sync/keyStore';
import type { DeviceRecord } from '../../../sync/keyStore';
import * as runner from '../../../sync/syncRunner';
import { IDLE_CHECK_MS, createAppLock, readLockRecord } from '../appLock';
import { createCycleData } from '../cycleData';
import { createSync } from '../sync';
import type { SyncServices } from '../sync';

/** The sync code with the real key store and the relay in memory. */
const services = (factory: IDBFactory | undefined = createFakeIndexedDb().factory) => {
  const { relay } = createRelayHarness();
  return { relay, keyStore: openKeyStore(factory), runner } satisfies SyncServices;
};

const start = (load: SyncServices = services()) =>
  createRoot(dispose => {
    const sync = createSync(createCycleData(), async () => load);
    return { lock: createAppLock(sync), sync, dispose };
  });

const reloads = () => {
  const reload = vi.fn();
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
  return reload;
};

const setVisibility = (state: 'hidden' | 'visible') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('createAppLock', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await closeLockedStorage();
    vi.useRealTimers();
  });

  it('turns the lock on and off, and keeps the chart readable', async () => {
    writeStorage(STORAGE_OBSERVATIONS_KEY, '[]');
    const { lock, dispose } = start();
    flush();
    expect(lock.record()).toBeNull();
    await lock.turnOn('482913');
    expect(lock.record()?.after).toBe(5);
    expect(readLockRecord()).toEqual(lock.record());
    expect(isSealed(localStorage.getItem(STORAGE_OBSERVATIONS_KEY))).toBe(true);
    expect(readStorage(STORAGE_OBSERVATIONS_KEY)).toBe('[]');
    lock.setAfter(15);
    expect(readLockRecord()?.after).toBe(15);
    await lock.turnOff();
    expect(lock.record()).toBeNull();
    expect(localStorage.getItem(STORAGE_LOCK_KEY)).toBeNull();
    expect(localStorage.getItem(STORAGE_OBSERVATIONS_KEY)).toBe('[]');
    // Without a lock, the time does not change
    lock.setAfter(1);
    expect(localStorage.getItem(STORAGE_LOCK_KEY)).toBeNull();
    dispose();
  });

  it('locks after the chosen minutes in the background', async () => {
    const reload = reloads();
    vi.useFakeTimers({ toFake: ['Date'] });
    const { record } = await createLock('482913', 1);
    localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(record));
    const { dispose } = start();
    flush();
    // A visible page that was never hidden stays open
    setVisibility('visible');
    setVisibility('hidden');
    vi.advanceTimersByTime(30_000);
    setVisibility('visible');
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
    setVisibility('hidden');
    vi.advanceTimersByTime(60_000);
    setVisibility('visible');
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    dispose();
    setVisibility('hidden');
  });

  describe('on a page that stays open', () => {
    const openPage = async () => {
      const reload = reloads();
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      const { record } = await createLock('482913', 1);
      localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(record));
      const { dispose } = start();
      flush();
      return { reload, dispose };
    };

    it('locks after the chosen minutes without use', async () => {
      const { reload, dispose } = await openPage();
      vi.advanceTimersByTime(59_000);
      await Promise.resolve();
      expect(reload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(IDLE_CHECK_MS);
      await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
      dispose();
      vi.advanceTimersByTime(600_000);
      await Promise.resolve();
      expect(reload).toHaveBeenCalledOnce();
    });

    it.each(['pointerdown', 'pointermove', 'keydown', 'wheel', 'click', 'input'])(
      'stays open with use: %s',
      async type => {
        const { reload, dispose } = await openPage();
        // A part of the page that keeps the event to itself still counts
        const stop = (event: Event) => event.stopPropagation();
        document.body.addEventListener(type, stop);
        for (let i = 0; i < 4; i++) {
          vi.advanceTimersByTime(45_000);
          document.body.dispatchEvent(new Event(type, { bubbles: true }));
        }
        await Promise.resolve();
        expect(reload).not.toHaveBeenCalled();
        document.body.removeEventListener(type, stop);
        dispose();
      }
    );

    it('locks at the first use after the computer slept', async () => {
      const { reload, dispose } = await openPage();
      // During the sleep the clock goes on, and no timer runs
      vi.setSystemTime(Date.now() + 3_600_000);
      document.body.dispatchEvent(new Event('pointermove', { bubbles: true }));
      await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
      dispose();
    });
  });

  it('stays open without a lock', async () => {
    const reload = reloads();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const { dispose } = start();
    flush();
    setVisibility('hidden');
    vi.advanceTimersByTime(3_600_000);
    setVisibility('visible');
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
    dispose();
  });

  it('starts again when another tab changes the lock', () => {
    const reload = reloads();
    const { dispose } = start();
    flush();
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_OBSERVATIONS_KEY }));
    expect(reload).not.toHaveBeenCalled();
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_LOCK_KEY }));
    expect(reload).toHaveBeenCalledOnce();
    dispose();
  });

  it('adds a passkey after the passcode, and removes it', async () => {
    installFakePasskeys();
    const { lock, dispose } = start();
    flush();
    await lock.turnOn('482913');
    expect(await lock.addPasskey('000000', 'Fertility tracker')).toBe('passcode');
    expect(await lock.addPasskey('482913', 'Fertility tracker')).toBe('added');
    expect(readLockRecord()?.passkey).toBeDefined();
    lock.setAfter(1);
    expect(readLockRecord()?.passkey).toBeDefined();
    lock.removePasskey();
    expect(readLockRecord()?.passkey).toBeUndefined();
    installFakePasskeys({ refuse: true });
    expect(await lock.addPasskey('482913', 'Fertility tracker')).toBe('device');
    removeFakePasskeys();
    dispose();
  });

  it('never writes a passkey over the lock of another tab', async () => {
    installFakePasskeys();
    const { lock, dispose } = start();
    flush();
    await lock.turnOn('482913');
    const mine = localStorage.getItem(STORAGE_LOCK_KEY);
    const other = JSON.stringify((await createLock('of another tab')).record);
    // The other tab changes the lock while the device asks for the face or finger
    const adding = lock.addPasskey('482913', 'Fertility tracker');
    localStorage.setItem(STORAGE_LOCK_KEY, other);
    await expect(adding).rejects.toThrow('The lock changed');
    expect(localStorage.getItem(STORAGE_LOCK_KEY)).toBe(other);
    await expect(lock.addPasskey('482913', 'Fertility tracker')).rejects.toThrow(
      'The lock changed'
    );
    lock.removePasskey();
    expect(localStorage.getItem(STORAGE_LOCK_KEY)).toBe(other);
    localStorage.setItem(STORAGE_LOCK_KEY, mine as string);
    removeFakePasskeys();
    dispose();
  });

  it('encrypts the keys of the sync, replaces its token, and gives them back', async () => {
    const { factory, databases } = createFakeIndexedDb();
    const stored = () =>
      JSON.stringify(databases.get('fertility-tracker-sync')?.get('device')?.get('current'));
    const load = services(factory);
    const { record: old } = await createVault(load.relay, load.keyStore, 'Phone');
    expect(stored()).toContain(old.token);
    const { lock, sync, dispose } = start(load);
    flush();
    await lock.turnOn('482913');
    expect(stored()).not.toContain(old.token);
    expect(stored()).not.toContain(old.vaultId);
    await sync.syncNow();
    const next = (await load.keyStore.load()) as DeviceRecord;
    expect(next.token).not.toBe(old.token);
    // A copy of the disk from before the lock reads nothing more
    await expect(openSession(load.relay, { save: async () => {} }, old)).rejects.toMatchObject({
      detail: { status: 401 },
    });
    await lock.turnOff();
    expect(await load.keyStore.load()).toEqual(next);
    expect(stored()).toContain(next.token);
    dispose();
  });

  it('works in a browser that blocks IndexedDB, and not after another failure', async () => {
    const blocked = start({ ...services(), keyStore: openKeyStore(undefined) });
    flush();
    await blocked.lock.turnOn('482913');
    expect(blocked.lock.record()).not.toBeNull();
    await blocked.lock.turnOff();
    blocked.dispose();
    const { factory, state } = createFakeIndexedDb();
    const broken = start(services(factory));
    flush();
    await broken.sync.syncNow();
    state.failNextOpen = true;
    await expect(broken.lock.turnOn('482913')).rejects.toThrow('Fake failure');
    expect(readLockRecord()).toBeNull();
    broken.dispose();
  });

  it('stays off when the encrypted chart does not fit', async () => {
    const text = JSON.stringify([{ date: '2026-10-01', bleeding: 'H', notes: 'x'.repeat(3000) }]);
    writeStorage(STORAGE_OBSERVATIONS_KEY, text);
    const { lock, sync, dispose } = start();
    flush();
    await sync.syncNow();
    limitStorage(600);
    await expect(lock.turnOn('482913')).rejects.toThrow('Not encrypted');
    expect(lock.record()).toBeNull();
    expect(readLockRecord()).toBeNull();
    expect(localStorage.getItem(STORAGE_OBSERVATIONS_KEY)).toBe(text);
    dispose();
  });

  it('never writes over the lock of another tab', async () => {
    const { lock, dispose } = start();
    flush();
    const other = JSON.stringify((await createLock('of another tab')).record);
    localStorage.setItem(STORAGE_LOCK_KEY, other);
    await expect(lock.turnOn('482913')).rejects.toThrow('The lock changed');
    expect(localStorage.getItem(STORAGE_LOCK_KEY)).toBe(other);
    localStorage.removeItem(STORAGE_LOCK_KEY);
    await lock.turnOn('482913');
    localStorage.setItem(STORAGE_LOCK_KEY, other);
    lock.setAfter(15);
    await expect(lock.turnOff()).rejects.toThrow('The lock changed');
    expect(localStorage.getItem(STORAGE_LOCK_KEY)).toBe(other);
    dispose();
  });
});
