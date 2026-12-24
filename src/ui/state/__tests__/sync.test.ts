import { createRoot, createSignal, flush } from 'solid-js';
import { createLock } from '../../../domain/appLock';
import { serializeConflicts } from '../../../domain/sync/syncStorage';
import { serializeObservations } from '../../../domain/storageFormat';
import { createVault, vaultStoreOf } from '../../../sync/deviceVault';
import type { DeviceRecord } from '../../../sync/keyStore';
import * as runner from '../../../sync/syncRunner';
import { joinMember } from '../../../test/joinMember';
import { createMemoryKeyStore, createRelayHarness } from '../../../test/relayHarness';
import type { Observation } from '../../../types/crms';
import {
  closeLockedStorage,
  flushStorage,
  openLockedStorage,
  readStorage,
  writeStorage,
} from '../../../utils/storage';
import {
  STORAGE_LAST_SYNC_AT_KEY,
  STORAGE_LOCK_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SYNC_ACTIVITY_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../../utils/storageKeys';
import { createCycleData } from '../cycleData';
import type { CycleData } from '../cycleData';
import { CHANGE_SYNC_DELAY_MS, VISIBLE_SYNC_INTERVAL_MS, createSync } from '../sync';
import type { SyncServices } from '../sync';

const clock = { time: 5, counter: 0, member: 'other' };

const setup = async () => {
  const harness = createRelayHarness();
  const keyStore = createMemoryKeyStore();
  await createVault(harness.relay, keyStore, 'Phone');
  const runs = { count: 0 };
  const services: SyncServices = {
    relay: harness.relay,
    keyStore,
    runner: {
      ...runner,
      runSync: async input => {
        runs.count += 1;
        return runner.runSync(input);
      },
    },
  };
  const load = vi.fn(async () => services);
  const vault = async () =>
    vaultStoreOf(harness.relay, keyStore, (await keyStore.load()) as DeviceRecord);
  return { ...harness, keyStore, services, runs, load, vault };
};

const start = (load: () => Promise<SyncServices>, data?: Parameters<typeof createSync>[0]) =>
  createRoot(dispose => {
    const cycle = createCycleData();
    const sync = createSync(data ?? cycle, load);
    return { sync, data: cycle, dispose };
  });

const until = (check: () => void) =>
  vi.waitFor(() => {
    flush();
    check();
  });
const online = () => window.dispatchEvent(new Event('online'));
const kinds = (sync: ReturnType<typeof createSync>) => sync.activity().map(e => e.kind);

describe('createSync', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('loads the sync code of the browser, which has no key store in the tests', async () => {
    const { sync, dispose } = createRoot(dispose => ({
      sync: createSync(createCycleData()),
      dispose,
    }));
    await expect(sync.services()).resolves.toHaveProperty('relay');
    await expect(sync.syncNow()).resolves.toEqual({ status: 'notLoaded' });
    dispose();
  });

  it('syncs at the start and notes a quiet sync', async () => {
    const { load, runs } = await setup();
    const { sync, data, dispose } = start(load);
    await until(() => expect(sync.lastSyncedAt()).not.toBeNull());
    expect(runs.count).toBe(1);
    expect(sync.hasRecord()).toBe(true);
    expect(data.lastSyncDate()).not.toBeNull();
    expect(kinds(sync)).toEqual(['synced']);
    expect(JSON.parse(localStorage.getItem(STORAGE_SYNC_ACTIVITY_KEY) as string)).toHaveLength(1);
    dispose();
  });

  it('undoes a change after a sync on both devices, with the Peak Days of the two cycles', async () => {
    const { load, vault } = await setup();
    const days = [
      { date: '2026-10-05', stretch: '10' as const, isManualPeak: true },
      { date: '2026-10-08', bleeding: 'H' as const, isCycleStart: true },
      { date: '2026-10-12', stretch: '10' as const, isManualPeak: true },
    ];
    const { sync, data, dispose } = start(load);
    for (const input of days) data.saveObservation(input);
    flush();
    await sync.syncNow();
    const start8 = data.observations().find(o => o.date === '2026-10-08') as Observation;
    const undo = data.deleteObservation(start8.id);
    flush();
    const store = await vault();
    const read = await store.read();
    const remote = { date: '2026-10-20', day: { stretch: '0' as const }, clock };
    await store.write([...(read?.days ?? []), remote], read?.etag ?? null);
    await sync.syncNow();
    flush();
    const peaks = () =>
      data
        .observations()
        .filter(o => o.isManualPeak)
        .map(o => o.date);
    expect(peaks()).toEqual(['2026-10-12']);
    undo();
    flush();
    await sync.syncNow();
    flush();
    expect(peaks()).toEqual(['2026-10-05', '2026-10-12']);
    const synced = (await store.read())?.days ?? [];
    expect(synced.filter(entry => entry.day).map(entry => entry.date)).toEqual([
      ...days.map(d => d.date),
      '2026-10-20',
    ]);
    expect(synced.filter(entry => entry.peak?.value).map(entry => entry.date)).toEqual(peaks());
    dispose();
  });

  it('keeps both Peak Days when Undo splits the cycles again while a sync runs', async () => {
    const { load, vault, services } = await setup();
    const { sync, data, dispose } = start(load);
    data.saveObservation({ date: '2026-10-05', stretch: '10', isManualPeak: true });
    data.saveObservation({ date: '2026-10-08', bleeding: 'H', isCycleStart: true });
    data.saveObservation({ date: '2026-10-12', stretch: '10', isManualPeak: true });
    flush();
    await sync.syncNow();
    const undo = data.deleteObservation(data.observations()[1]?.id as string);
    flush();
    // The tap on Undo comes while the sync writes the vault
    const putVault = services.relay.putVault;
    vi.spyOn(services.relay, 'putVault').mockImplementationOnce(async (...args) => {
      const written = await putVault(...args);
      undo();
      flush();
      return written;
    });
    const peaks = () => data.observations().map(o => [o.date, o.isManualPeak]);
    const expected = [
      ['2026-10-05', true],
      ['2026-10-08', false],
      ['2026-10-12', true],
    ];
    await sync.syncNow();
    flush();
    expect(peaks()).toEqual(expected);
    await sync.syncNow();
    flush();
    expect(peaks()).toEqual(expected);
    const synced = (await (await vault()).read())?.days ?? [];
    expect(synced.map(entry => [entry.date, entry.peak?.value ?? false])).toEqual(expected);
    dispose();
  });

  it('notes the days that came from another device, and does not sync them back', async () => {
    const { load, runs, vault } = await setup();
    const store = await vault();
    const read = await store.read();
    await store.write([{ date: '2026-10-01', day: { bleeding: 'H' }, clock }], read?.etag ?? null);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { sync, data, dispose } = start(load);
    await until(() => expect(data.observations()).toHaveLength(1));
    await until(() => expect(sync.activity()[0]).toMatchObject({ kind: 'received', n: 1 }));
    await vi.advanceTimersByTimeAsync(CHANGE_SYNC_DELAY_MS + 100);
    expect(runs.count).toBe(1);
    dispose();
  });

  it('does not sync again after a sync that changes nothing', async () => {
    const { load, runs } = await setup();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { sync, dispose } = start(load);
    await until(() => expect(sync.lastSyncedAt()).not.toBeNull());
    await vi.advanceTimersByTimeAsync(CHANGE_SYNC_DELAY_MS + 100);
    expect(runs.count).toBe(1);
    dispose();
  });

  it('keeps the wait of a change when a sync that changes nothing ends', async () => {
    const { load, runs, services, vault } = await setup();
    const { sync, data, dispose } = start(load);
    await until(() => expect(sync.lastSyncedAt()).not.toBeNull());
    let release: () => void = () => undefined;
    const blocked = new Promise<void>(resolve => (release = resolve));
    const runSync = services.runner.runSync;
    services.runner = {
      ...services.runner,
      runSync: async input => {
        const result = await runSync(input);
        await blocked;
        return result;
      },
    };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const quiet = sync.syncNow();
    await until(() => expect(runs.count).toBe(2));
    data.saveObservation({ date: '2026-10-01', bleeding: 'H' });
    flush();
    release();
    await quiet;
    flush();
    await vi.advanceTimersByTimeAsync(CHANGE_SYNC_DELAY_MS + 100);
    expect(runs.count).toBe(3);
    const store = await vault();
    await vi.waitFor(async () => expect((await store.read())?.days).toHaveLength(1));
    // The next test must not get the writes of this sync
    await sync.withSync(async () => undefined);
    dispose();
  });

  it('syncs after a change, when the page shows after a minute and when the browser is online', async () => {
    const { load, runs } = await setup();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { sync, data, dispose } = start(load);
    await until(() => expect(sync.lastSyncedAt()).not.toBeNull());
    data.saveObservation({ date: '2026-10-01', bleeding: 'H' });
    flush();
    await vi.advanceTimersByTimeAsync(CHANGE_SYNC_DELAY_MS - 1000);
    data.saveObservation({ date: '2026-10-02', bleeding: 'H' });
    flush();
    await vi.advanceTimersByTimeAsync(CHANGE_SYNC_DELAY_MS - 1000);
    expect(runs.count).toBe(1);
    await vi.advanceTimersByTimeAsync(1100);
    await until(() => expect(runs.count).toBe(2));
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(50);
    expect(runs.count).toBe(2);
    await vi.advanceTimersByTimeAsync(VISIBLE_SYNC_INTERVAL_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    await until(() => expect(runs.count).toBe(3));
    online();
    await until(() => expect(runs.count).toBe(4));
    dispose();
    online();
    await vi.advanceTimersByTimeAsync(50);
    expect(runs.count).toBe(4);
  });

  it('uses a Web Lock, and keeps the old time when the browser refuses the new one', async () => {
    const { load } = await setup();
    const request = vi.fn((_name: string, run: () => Promise<unknown>) => run());
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === STORAGE_LAST_SYNC_AT_KEY) throw new Error('QuotaExceededError');
      setItem(key, value);
    });
    const { sync, data, dispose } = start(load);
    await until(() => expect(data.lastSyncDate()).not.toBeNull());
    expect(sync.lastSyncedAt()).toBeNull();
    expect(request).toHaveBeenCalledWith('fertility-tracker-sync', expect.any(Function));
    Reflect.deleteProperty(navigator, 'locks');
    dispose();
  });

  it('runs one sync at a time, and one more after it', async () => {
    const { load, runs, services } = await setup();
    let release: () => void = () => undefined;
    const blocked = new Promise<void>(resolve => (release = resolve));
    const runSync = services.runner.runSync;
    services.runner = {
      ...services.runner,
      runSync: async input => {
        if (runs.count === 0) await blocked;
        return runSync(input);
      },
    };
    const { dispose } = start(load);
    await until(() => expect(load).toHaveBeenCalled());
    online();
    online();
    release();
    await until(() => expect(runs.count).toBe(2));
    await new Promise(r => setTimeout(r, 50));
    expect(runs.count).toBe(2);
    dispose();
  });

  it('loads the code again after a failed load', async () => {
    const { services } = await setup();
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(services);
    const { sync, dispose } = start(load);
    await until(() => expect(load).toHaveBeenCalledTimes(1));
    await expect(sync.services()).resolves.toBe(services);
    await expect(sync.services()).resolves.toBe(services);
    expect(load).toHaveBeenCalledTimes(2);
    dispose();
  });

  it('counts the failed syncs and notes the error once', async () => {
    const { load, failWhen } = await setup();
    failWhen(() => true);
    const { sync, dispose } = start(load);
    await until(() => expect(sync.failures()).toBe(1));
    expect(sync.lastError()?.reason).toBe('relay');
    await sync.syncNow();
    flush();
    expect(sync.failures()).toBe(2);
    expect(kinds(sync)).toEqual(['error']);
    failWhen(null);
    await sync.syncNow();
    flush();
    expect(sync.failures()).toBe(0);
    expect(sync.lastError()).toBeNull();
    dispose();
  });

  it('notes the days that lost a conflict', async () => {
    const { load, vault } = await setup();
    const { sync, data, dispose } = start(load);
    await until(() => expect(sync.lastSyncedAt()).not.toBeNull());
    data.saveObservation({ date: '2026-10-01', bleeding: 'H' });
    flush();
    const store = await vault();
    const read = await store.read();
    const later = { ...clock, time: Date.now() + 60_000 };
    await store.write(
      [{ date: '2026-10-01', day: { bleeding: 'M' }, clock: later }],
      read?.etag ?? null
    );
    await sync.syncNow();
    flush();
    expect(sync.activity()).toMatchObject([
      { kind: 'conflict', n: 1 },
      { kind: 'received', n: 1 },
      { kind: 'synced' },
    ]);
    expect(sync.conflicts()).toHaveLength(1);
    dispose();
  });

  it('keeps the last error and notes nothing when the list cannot sync', async () => {
    const { load, failWhen } = await setup();
    const [saveFailed, setSaveFailed] = createSignal(false);
    const real = createRoot(() => createCycleData());
    const { sync, dispose } = start(load, { ...real, saveFailed } as CycleData);
    failWhen(() => true);
    await sync.syncNow();
    flush();
    expect(sync.lastError()?.reason).toBe('relay');
    const noted = sync.activity();
    failWhen(null);
    setSaveFailed(true);
    flush();
    expect(sync.held()).toBeNull();
    await expect(sync.syncNow()).resolves.toEqual({ status: 'skipped', reason: 'saveFailed' });
    flush();
    expect(sync.held()).toBe('saveFailed');
    expect(sync.lastError()?.reason).toBe('relay');
    expect(sync.activity()).toEqual(noted);
    setSaveFailed(false);
    flush();
    await sync.syncNow();
    flush();
    expect(sync.held()).toBeNull();
    dispose();
  });

  it('keeps the wait of a change when the browser refuses the days of a sync', async () => {
    const { load, vault } = await setup();
    const store = await vault();
    const read = await store.read();
    await store.write([{ date: '2026-10-01', day: { bleeding: 'H' }, clock }], read?.etag ?? null);
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === STORAGE_OBSERVATIONS_KEY) throw new Error('QuotaExceededError');
      setItem(key, value);
    });
    const { sync, data, dispose } = start(load);
    await until(() => expect(data.saveFailed()).toBe(true));
    expect(sync.lastSyncedAt()).toBeNull();
    dispose();
  });

  it('reads the shared chart on a reader device, and notes its errors', async () => {
    const { relay, keyStore, services, vault, failWhen } = await setup();
    const store = await vault();
    const read = await store.read();
    await store.write([{ date: '2026-10-01', day: { bleeding: 'H' }, clock }], read?.etag ?? null);
    const reader = await joinMember(relay, keyStore, 'reader');
    const load = vi.fn(async () => ({ ...services, keyStore: reader.keyStore }));
    localStorage.setItem(STORAGE_SHARED_CHART_KEY, 'not json');
    const { sync, data, dispose } = start(load);
    expect(sync.sharedDays()).toBeNull();
    await until(() => expect(sync.sharedDays()).toHaveLength(1));
    expect(data.observations()).toEqual([]);
    expect(kinds(sync)).toEqual(['read']);
    failWhen(() => true);
    await expect(sync.syncNow()).resolves.toMatchObject({ status: 'error' });
    flush();
    expect(kinds(sync)).toEqual(['error', 'read']);
    dispose();
  });

  it('reads again what another tab stored', async () => {
    const { load } = await setup();
    const { sync, dispose } = start(load);
    await until(() => expect(sync.lastSyncedAt()).not.toBeNull());
    localStorage.setItem(STORAGE_LAST_SYNC_AT_KEY, '12');
    localStorage.setItem(STORAGE_SYNC_ACTIVITY_KEY, '[{"at":12,"kind":"joined"}]');
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }));
    flush();
    expect(sync.lastSyncedAt()).not.toBe(12);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_SYNC_ACTIVITY_KEY }));
    flush();
    expect(sync.lastSyncedAt()).toBe(12);
    expect(kinds(sync)).toEqual(['joined']);
    localStorage.setItem(STORAGE_LAST_SYNC_AT_KEY, 'never');
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    flush();
    expect(sync.lastSyncedAt()).toBeNull();
    dispose();
  });

  it('asks before the sync deletes days', async () => {
    const { load, services } = await setup();
    const answers: boolean[] = [];
    const runSync = services.runner.runSync;
    services.runner = {
      ...services.runner,
      runSync: async input => {
        answers.push(await input.confirmDeletions(['a', 'b']));
        return runSync(input);
      },
    };
    const { sync, dispose } = start(load);
    await until(() => expect(sync.question()?.count).toBe(2));
    sync.question()?.answer(false);
    flush();
    expect(sync.question()).toBeNull();
    await until(() => expect(answers).toEqual([false]));
    dispose();
  });

  it('runs an action after the sync, and reads the record after it', async () => {
    const { load, keyStore } = await setup();
    const { sync, dispose } = start(load);
    await until(() => expect(sync.hasRecord()).toBe(true));
    sync.log({ kind: 'invited' });
    await expect(sync.withSync(async () => 'done')).resolves.toBe('done');
    await expect(
      sync.withSync(async loaded => {
        await loaded.keyStore.clear();
        throw new Error('left');
      })
    ).rejects.toThrow('left');
    flush();
    expect(sync.held()).toBeNull();
    expect(sync.hasRecord()).toBe(false);
    vi.spyOn(keyStore, 'load').mockRejectedValue(new Error('blocked'));
    await sync.withSync(async () => undefined);
    flush();
    expect(sync.hasRecord()).toBe(false);
    expect(kinds(sync)[0]).toBe('invited');
    dispose();
  });

  it('restores or dismisses the days of a conflict', async () => {
    const day = (date: string, bleeding: 'H' | 'M') =>
      ({
        id: date,
        date,
        bleeding,
        modifiers: [],
        symptoms: [],
        cycleDay: 1,
        isManualPeak: true,
      }) as unknown as Observation;
    localStorage.setItem(
      STORAGE_OBSERVATIONS_KEY,
      serializeObservations([day('2026-10-01', 'H'), day('2026-10-02', 'H')])
    );
    const list = [
      { date: '2026-10-01', day: { bleeding: 'M' as const }, clock },
      { date: '2026-10-02', day: null, clock },
      { date: '2026-10-03', day: null, clock },
      { date: '2026-10-04', day: { bleeding: 'L' as const }, clock },
    ];
    localStorage.setItem(STORAGE_SYNC_CONFLICTS_KEY, serializeConflicts(list));
    const { sync, data, dispose } = start(async () => {
      throw new Error('no sync in this test');
    });
    expect(sync.conflicts()).toHaveLength(4);
    for (const conflict of list.slice(0, 3)) await sync.resolveConflict(conflict, true);
    await sync.resolveConflict(list[3] as never, false);
    await sync.resolveConflict(list[3] as never, true);
    flush();
    expect(sync.conflicts()).toEqual([]);
    expect(data.observations().map(o => [o.date, o.bleeding, o.isManualPeak])).toEqual([
      ['2026-10-01', 'M', true],
    ]);
    dispose();
  });

  it('forgets the sync state when the encrypted days or the encrypted state do not save', async () => {
    const { record, key } = await createLock('482913');
    localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(record));
    await openLockedStorage(key, record);
    const { load } = await setup();
    const { sync, dispose } = start(load);
    await until(() => expect(sync.lastSyncedAt()).not.toBeNull());
    await flushStorage();
    const failed = async (name: string) => {
      writeStorage(STORAGE_SYNC_STATE_KEY, '{}');
      await flushStorage();
      writeStorage(name, '[]');
      const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('Full', 'QuotaExceededError');
      });
      expect(await flushStorage()).toBe(false);
      full.mockRestore();
      return readStorage(STORAGE_SYNC_STATE_KEY);
    };
    expect(await failed(STORAGE_SYNC_ACTIVITY_KEY)).toBe('{}');
    expect(await failed(STORAGE_OBSERVATIONS_KEY)).toBeNull();
    expect(await failed(STORAGE_SYNC_STATE_KEY)).toBeNull();
    dispose();
    await closeLockedStorage();
  });
});
