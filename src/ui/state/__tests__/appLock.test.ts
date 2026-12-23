import { createRoot, flush } from 'solid-js';
import { createLock, isSealed } from '../../../domain/appLock';
import { closeLockedStorage, readStorage, writeStorage } from '../../../utils/storage';
import { STORAGE_LOCK_KEY, STORAGE_OBSERVATIONS_KEY } from '../../../utils/storageKeys';
import { installFakePasskeys, removeFakePasskeys } from '../../../test/fakePasskeys';
import { createAppLock, readLockRecord } from '../appLock';

const start = () =>
  createRoot(dispose => {
    const lock = createAppLock();
    return { lock, dispose };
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
    await closeLockedStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('turns the lock on and off, and keeps the chart readable', async () => {
    writeStorage(STORAGE_OBSERVATIONS_KEY, '[{"notes":"secret"}]');
    const { lock, dispose } = start();
    flush();
    expect(lock.record()).toBeNull();
    await lock.turnOn('482913');
    expect(lock.record()?.after).toBe(5);
    expect(readLockRecord()).toEqual(lock.record());
    expect(isSealed(localStorage.getItem(STORAGE_OBSERVATIONS_KEY))).toBe(true);
    expect(readStorage(STORAGE_OBSERVATIONS_KEY)).toBe('[{"notes":"secret"}]');
    lock.setAfter(15);
    expect(readLockRecord()?.after).toBe(15);
    await lock.turnOff();
    expect(lock.record()).toBeNull();
    expect(localStorage.getItem(STORAGE_LOCK_KEY)).toBeNull();
    expect(localStorage.getItem(STORAGE_OBSERVATIONS_KEY)).toBe('[{"notes":"secret"}]');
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

  it('stays open in the background without a lock', async () => {
    const reload = reloads();
    vi.useFakeTimers({ toFake: ['Date'] });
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
});
