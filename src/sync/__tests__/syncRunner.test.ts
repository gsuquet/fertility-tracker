import { describe, expect, it, vi } from 'vitest';
import { createLock } from '../../domain/appLock';
import { serializeObservations } from '../../domain/storageFormat';
import { writeObservations } from '../../domain/storedObservations';
import { parseConflicts, parseSyncState, serializeSyncState } from '../../domain/sync/syncStorage';
import { parseVaultDays } from '../../domain/sync/vaultContent';
import type { VaultDay } from '../../domain/sync/vaultContent';
import { DEFAULT_RELAY_HOST } from '../../relay/handler';
import { makeObservation } from '../../test/factories';
import { joinMember } from '../../test/joinMember';
import { createMemoryKeyStore, createRelayHarness } from '../../test/relayHarness';
import type { Observation } from '../../types/crms';
import { getTodayStr } from '../../utils/dateUtils';
import {
  closeLockedStorage,
  flushStorage,
  openLockedStorage,
  readStorage,
  writeStorage,
} from '../../utils/storage';
import {
  STORAGE_LAST_BACKUP_KEY,
  STORAGE_LOCK_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_OBSERVATIONS_MARK_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../utils/storageKeys';
import { checkStoredMark } from '../../utils/syncTrust';
import { createVault, vaultStoreOf } from '../deviceVault';
import type { DeviceRecord, KeyStore } from '../keyStore';
import { removeMember } from '../membership';
import { createRelayClient } from '../relayClient';
import { runSync } from '../syncRunner';
import type { ObservationStore, RunInput } from '../syncRunner';

const day = (date: string, bleeding: 'H' | 'M' | 'L') =>
  makeObservation({ id: `obs_${date}`, date, bleeding, codeString: bleeding });
const dates = (list: { date?: string }[]) => list.map(o => o.date);
const syncState = () => parseSyncState(localStorage.getItem(STORAGE_SYNC_STATE_KEY));
const conflicts = () => parseConflicts(localStorage.getItem(STORAGE_SYNC_CONFLICTS_KEY));

/** The observations of a device in the browser storage, without the interface. */
const observationStore = (initial: Observation[] = []) => {
  let list = initial;
  const save = (next: Observation[]) => {
    if (!writeObservations(serializeObservations(next))) return false;
    list = next;
    return true;
  };
  save(initial);
  return {
    observations: () => list,
    saveFailed: () => false,
    recoveryData: () => null,
    applySyncedObservations: inputs =>
      save(
        inputs.map(input => makeObservation({ ...(input as Observation), id: `obs_${input.date}` }))
      ),
    save,
  } satisfies ObservationStore & { save: (next: Observation[]) => boolean };
};

/** The browser refuses the writes of one key. */
const refuse = (refused: string) => {
  const setItem = localStorage.setItem.bind(localStorage);
  return vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key === refused) throw new Error('QuotaExceededError');
    setItem(key, value);
  });
};

const recordOf = async (keyStore: KeyStore) => (await keyStore.load()) as DeviceRecord;

const setup = async (initial: Observation[] = [day('2026-10-01', 'H')]) => {
  const harness = createRelayHarness();
  const keyStore = createMemoryKeyStore();
  await createVault(harness.relay, keyStore, 'Phone');
  const store = observationStore(initial);
  const run = async (extra: Partial<RunInput> = {}) =>
    runSync({
      relay: harness.relay,
      keyStore,
      record: await keyStore.load(),
      store,
      now: 1_000,
      confirmDeletions: async () => true,
      ...extra,
    });
  const vault = async () => vaultStoreOf(harness.relay, keyStore, await recordOf(keyStore));
  const vaultDays = async () => (await (await vault()).read())?.days ?? [];
  /** Another device changes the vault. */
  const change = async (edit: (days: VaultDay[]) => VaultDay[]) => {
    const other = await vault();
    const read = await other.read();
    await other.write(edit(read?.days ?? []), read?.etag ?? null);
  };
  /** A relay client that sees each request, and can answer it. */
  const watched = (see: (request: Request) => Response | undefined) =>
    createRelayClient(
      async request => see(request) ?? harness.fetcher(request),
      `https://${DEFAULT_RELAY_HOST}`
    );
  return { ...harness, keyStore, store, run, vaultDays, change, watched };
};

const remote = (date: string, bleeding: 'H' | 'M' | 'L' | null, time: number): VaultDay => ({
  date,
  day: bleeding && { bleeding },
  clock: { time, counter: 0, member: 'other' },
});

describe('runSync on a device that records', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is off without a device record', async () => {
    const { run } = await setup();
    expect(await run({ record: null })).toEqual({ status: 'off' });
    expect(syncState()).toBeNull();
  });

  it('keeps the state of the first sync of a list without its mark', async () => {
    const { run, store, vaultDays } = await setup();
    // A version without the sync wrote the list
    localStorage.removeItem(STORAGE_OBSERVATIONS_MARK_KEY);
    expect(await run()).toMatchObject({ status: 'synced' });
    expect(syncState()?.base).toHaveLength(1);
    store.save([]);
    expect(await run({ now: 2_000 })).toMatchObject({ status: 'synced' });
    expect(store.observations()).toHaveLength(0);
    expect((await vaultDays()).map(entry => entry.day)).toEqual([null]);
  });

  it('syncs as a first sync, then sends a change of the device', async () => {
    const { run, store, vaultDays, keyStore } = await setup();
    expect(await run()).toEqual({ status: 'synced', received: 0, conflicts: 0 });
    expect(syncState()?.member).toBe((await recordOf(keyStore)).memberId);
    expect(syncState()?.base).toHaveLength(1);
    expect(dates(await vaultDays())).toEqual(['2026-10-01']);
    store.save([day('2026-10-01', 'M')]);
    expect(await run({ now: 2_000 })).toMatchObject({ status: 'synced' });
    expect((await vaultDays())[0]?.day?.bleeding).toBe('M');
  });

  it('receives the days of another device, and counts them', async () => {
    const { run, change, store } = await setup();
    await run();
    await change(days => [...days, remote('2026-10-02', 'M', 5), remote('2026-10-03', 'L', 5)]);
    expect(await run({ now: 2_000 })).toEqual({ status: 'synced', received: 2, conflicts: 0 });
    expect(dates(store.observations())).toEqual(['2026-10-01', '2026-10-02', '2026-10-03']);
  });

  it('keeps the losing version of a day that changed on two devices', async () => {
    const { run, change, store } = await setup();
    await run();
    store.save([day('2026-10-01', 'M')]);
    await change(() => [remote('2026-10-01', 'L', 9_000)]);
    expect(await run({ now: 2_000 })).toEqual({ status: 'synced', received: 1, conflicts: 1 });
    expect(store.observations()[0]?.bleeding).toBe('L');
    expect(conflicts()).toMatchObject([{ date: '2026-10-01', day: { bleeding: 'M' } }]);
    // A second conflict on the date takes the place of the first in the list, and still counts
    store.save([day('2026-10-01', 'H')]);
    await change(() => [remote('2026-10-01', 'M', 19_000)]);
    expect(await run({ now: 12_000 })).toEqual({ status: 'synced', received: 1, conflicts: 1 });
    expect(conflicts()).toMatchObject([{ date: '2026-10-01', day: { bleeding: 'H' } }]);
  });

  it('keeps an edit made during the sync, and the version of the other device', async () => {
    const { run, change, store, watched } = await setup();
    await run();
    await change(() => [remote('2026-10-01', 'L', 9_000)]);
    const relay = watched(() => void store.save([day('2026-10-01', 'M')]));
    expect(await run({ relay, now: 2_000 })).toMatchObject({ status: 'synced', conflicts: 1 });
    expect(store.observations()[0]?.bleeding).toBe('M');
    expect(conflicts()).toMatchObject([{ date: '2026-10-01', day: { bleeding: 'L' } }]);
  });

  it('reads an unchanged vault without its text, and does not write the same state again', async () => {
    const { run, store, fetcher, keyStore } = await setup();
    await run();
    const statuses: number[] = [];
    const relay = createRelayClient(async request => {
      const response = await fetcher(request);
      statuses.push(response.status);
      return response;
    }, `https://${DEFAULT_RELAY_HOST}`);
    const setItem = vi.spyOn(localStorage, 'setItem');
    expect(await run({ relay, now: 2_000 })).toMatchObject({ status: 'synced' });
    expect(statuses).toEqual([304]);
    expect(setItem.mock.calls.map(([key]) => key)).not.toContain(STORAGE_SYNC_STATE_KEY);
    // A change: the device reads the vault in full for the write, and saves the new state
    const before = syncState()?.etag;
    store.save([day('2026-10-01', 'M')]);
    await run({ relay, now: 3_000 });
    expect(statuses).toEqual([304, 200, 200]);
    expect(syncState()?.etag).not.toBe(before);
    expect((await keyStore.load())?.last?.counter).toBe(3);
  });

  it('starts again as a first sync for a stored state of another member', async () => {
    const { run, keyStore } = await setup();
    localStorage.setItem(
      STORAGE_SYNC_STATE_KEY,
      serializeSyncState({
        member: 'other',
        clock: { time: 9, counter: 0, member: 'other' },
        local: [],
        base: [],
      })
    );
    await run();
    expect(syncState()?.member).toBe((await recordOf(keyStore)).memberId);
  });

  it('does not call the relay when the list of the tab cannot sync', async () => {
    const { run, store, watched } = await setup();
    const see = vi.fn(() => undefined);
    const relay = watched(see);
    const skipped = (reason: string) => ({ status: 'skipped', reason });
    expect(await run({ relay, store: { ...store, saveFailed: () => true } })).toEqual(
      skipped('saveFailed')
    );
    expect(await run({ relay, store: { ...store, recoveryData: () => '{broken' } })).toEqual(
      skipped('recoveryData')
    );
    localStorage.setItem(STORAGE_OBSERVATIONS_KEY, '[{"date":"2026-10-09"}]');
    expect(await run({ relay })).toEqual(skipped('otherTab'));
    expect(see).not.toHaveBeenCalled();
  });

  it('syncs when another tab stored the same days in another format', async () => {
    const { run, store, vaultDays } = await setup();
    writeObservations(serializeObservations(store.observations(), undefined, 1));
    expect(await run()).toMatchObject({ status: 'synced' });
    expect(dates(await vaultDays())).toEqual(['2026-10-01']);
  });

  it('waits for a tab that stored other days, or records that this version cannot read', async () => {
    const { run, store } = await setup();
    const same = serializeObservations(store.observations());
    for (const text of [
      serializeObservations([day('2026-10-01', 'M')]),
      serializeObservations([{ ...day('2026-10-01', 'H'), isManualPeak: true }]),
      serializeObservations([...store.observations(), day('2026-10-02', 'M')]),
      '[]',
      same.replace(/\]$/, ',{"date":"unknown"}]'),
      '{"schemaVersion":99}',
    ]) {
      localStorage.setItem(STORAGE_OBSERVATIONS_KEY, text);
      expect(await run()).toEqual({ status: 'skipped', reason: 'otherTab' });
      expect(localStorage.getItem(STORAGE_OBSERVATIONS_KEY)).toBe(text);
    }
  });

  it('forgets its state for a list that a version without the sync wrote', async () => {
    const { run, change, store, watched } = await setup();
    await run();
    // The old version lost a day of the vault. As a deleted day, it would go from the vault too.
    await change(days => [...days, remote('2026-10-02', 'M', 5)]);
    await run({ now: 2_000 });
    store.save([day('2026-10-01', 'H')]);
    const text = localStorage.getItem(STORAGE_OBSERVATIONS_KEY) as string;
    localStorage.clear();
    localStorage.setItem(STORAGE_OBSERVATIONS_KEY, text);
    localStorage.setItem(STORAGE_SYNC_STATE_KEY, 'old');
    expect(await run({ now: 3_000 })).toMatchObject({ status: 'synced', received: 1 });
    expect(dates(store.observations())).toEqual(['2026-10-01', '2026-10-02']);
    // The same during a sync, with the storage event of the other tab
    const relay = watched(() => void checkStoredMark('a list without its mark'));
    expect(await run({ relay, now: 4_000 })).toMatchObject({ status: 'synced' });
    expect(syncState()).toBeNull();
  });

  it('asks before it deletes many days, and deletes nothing after a no', async () => {
    const days = Array.from({ length: 8 }, (_, i) => day(`2026-10-0${i + 1}`, 'H'));
    const { run, change, store } = await setup(days);
    await run();
    await change(list => list.map(entry => remote(entry.date, null, 9_000)));
    const confirmDeletions = vi.fn(async () => false);
    expect(await run({ confirmDeletions, now: 2_000 })).toEqual({ status: 'cancelled' });
    expect(confirmDeletions).toHaveBeenCalledWith(dates(days));
    expect(store.observations()).toHaveLength(8);
    expect(await run({ now: 3_000 })).toMatchObject({ status: 'synced', received: 8 });
    expect(store.observations()).toEqual([]);
  });

  it('is busy when the vault changes at each attempt, and keeps the clock of the change', async () => {
    const { run, watched } = await setup();
    await run();
    const relay = watched(request =>
      request.method === 'PUT' ? new Response(null, { status: 412 }) : undefined
    );
    const store = observationStore([day('2026-10-01', 'M')]);
    expect(await run({ relay, store, now: 7_000 })).toEqual({ status: 'busy' });
    expect(syncState()?.local[0]?.clock.time).toBe(7_000);
  });

  it('gives a vault error and keeps the clock of the change, and rejects for other errors', async () => {
    const { run, store, failWhen, keyStore } = await setup();
    await run();
    store.save([day('2026-10-01', 'M')]);
    failWhen(() => true);
    expect(await run({ now: 7_000 })).toMatchObject({
      status: 'error',
      error: { reason: 'relay' },
    });
    expect(syncState()?.local[0]?.clock.time).toBe(7_000);
    failWhen(null);
    keyStore.save = async () => {
      throw new Error('full');
    };
    await expect(run({ now: 8_000 })).rejects.toThrow('full');
  });

  it('keeps the old state when the browser refuses the observations', async () => {
    const { run, change } = await setup();
    await run();
    const before = localStorage.getItem(STORAGE_SYNC_STATE_KEY);
    await change(days => [...days, remote('2026-10-02', 'M', 5)]);
    refuse(STORAGE_OBSERVATIONS_KEY);
    expect(await run({ now: 2_000 })).toEqual({ status: 'notSaved' });
    expect(localStorage.getItem(STORAGE_SYNC_STATE_KEY)).toBe(before);
  });

  it('deletes the old state when the browser refuses the new one', async () => {
    const { run, change } = await setup();
    await run();
    await change(days => [...days, remote('2026-10-02', 'M', 5)]);
    refuse(STORAGE_SYNC_STATE_KEY);
    expect(await run({ now: 2_000 })).toEqual({ status: 'notSaved' });
    expect(localStorage.getItem(STORAGE_SYNC_STATE_KEY)).toBeNull();
  });

  it('tells when the browser refuses the conflicts', async () => {
    const { run } = await setup();
    refuse(STORAGE_SYNC_CONFLICTS_KEY);
    expect(await run()).toEqual({ status: 'notSaved' });
    expect(syncState()).not.toBeNull();
  });
});

describe('runSync with the app lock', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await closeLockedStorage();
  });

  const withLock = async () => {
    const { record, key } = await createLock('482913');
    localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(record));
    await openLockedStorage(key, record);
    const made = await setup();
    await made.run();
    await made.change(days => [...days, remote('2026-10-02', 'M', 5)]);
    return made;
  };

  it('saves the days and the state encrypted before it ends', async () => {
    const { run } = await withLock();
    expect(await run({ now: 2_000 })).toEqual({ status: 'synced', received: 1, conflicts: 0 });
    const setItem = vi.spyOn(localStorage, 'setItem');
    await flushStorage();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('is not saved on a full storage, and keeps the days and the state from before', async () => {
    const { run, store } = await withLock();
    const before = readStorage(STORAGE_SYNC_STATE_KEY);
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    expect(await run({ now: 2_000 })).toEqual({ status: 'notSaved' });
    expect(dates(store.observations())).toEqual(['2026-10-01']);
    expect(readStorage(STORAGE_SYNC_STATE_KEY)).toBe(before);
  });

  it('is not saved when an encrypted write fails after the check for room', async () => {
    const { run } = await withLock();
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === STORAGE_OBSERVATIONS_KEY) {
        throw new DOMException('Full', 'QuotaExceededError');
      }
      setItem(key, value);
    });
    expect(await run({ now: 2_000 })).toEqual({ status: 'notSaved' });
  });

  it('does not count the failed write of a value that is not of the sync', async () => {
    const { run } = await withLock();
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === STORAGE_LAST_BACKUP_KEY) throw new DOMException('Full', 'QuotaExceededError');
      setItem(key, value);
    });
    writeStorage(STORAGE_LAST_BACKUP_KEY, '2026-10-01');
    expect(await run({ now: 2_000 })).toMatchObject({ status: 'synced' });
  });
});

describe('runSync with a token to renew', () => {
  it('replaces the token first, then syncs', async () => {
    const { keyStore, run } = await setup();
    const old = (await keyStore.load()) as DeviceRecord;
    await keyStore.save({ ...old, renewToken: true });
    expect(await run()).toMatchObject({ status: 'synced' });
    const next = (await keyStore.load()) as DeviceRecord;
    expect(next.token).not.toBe(old.token);
    expect(next).not.toHaveProperty('renewToken');
  });
});

describe('runSync on a reader device', () => {
  afterEach(() => vi.restoreAllMocks());

  /** A vault with one day of the owner, and a reader device with an empty storage. */
  const withReader = async () => {
    const owner = await setup();
    await owner.run();
    const { keyStore } = await joinMember(owner.relay, owner.keyStore, 'reader');
    localStorage.clear();
    const store = observationStore();
    const read = async () => owner.run({ keyStore, record: await keyStore.load(), store });
    return { ...owner, reader: { keyStore, store, read } };
  };

  it('writes the days of the vault to the shared chart, and nothing else', async () => {
    const { reader, keyStore } = await withReader();
    const keys = vi.spyOn(localStorage, 'setItem');
    expect(await reader.read()).toEqual({ status: 'read' });
    const shared = parseVaultDays(
      JSON.parse(localStorage.getItem(STORAGE_SHARED_CHART_KEY) as string)
    );
    expect(shared?.map(d => [d.date, d.day?.bleeding])).toEqual([['2026-10-01', 'H']]);
    // No sync state and no conflict list: the device does not merge the vault
    expect(keys.mock.calls.map(([key]) => key)).toEqual([
      STORAGE_SHARED_CHART_KEY,
      STORAGE_SHARED_READ_KEY,
    ]);
    expect(localStorage.getItem(STORAGE_SHARED_READ_KEY)).toBe(getTodayStr());
    expect(reader.store.observations()).toEqual([]);
    // The record keeps the counter of the vault that it read
    expect((await recordOf(reader.keyStore)).last?.counter).toBe(
      (await recordOf(keyStore)).last?.counter
    );
  });

  it('keeps the shared chart after a failed read, and tells a refused write', async () => {
    const { reader, relay, keyStore } = await withReader();
    await reader.read();
    const kept = localStorage.getItem(STORAGE_SHARED_CHART_KEY);
    for (const key of [STORAGE_SHARED_READ_KEY, STORAGE_SHARED_CHART_KEY]) {
      const spy = refuse(key);
      expect(await reader.read()).toEqual({ status: 'notSaved' });
      spy.mockRestore();
    }
    // A removed partner keeps the data that the device already shows
    const { memberId } = await recordOf(reader.keyStore);
    await removeMember(relay, keyStore, await recordOf(keyStore), memberId);
    expect(await reader.read()).toMatchObject({
      status: 'error',
      error: { reason: 'relay', detail: { status: 401 } },
    });
    expect(localStorage.getItem(STORAGE_SHARED_CHART_KEY)).toBe(kept);
  });

  it('rejects for the errors that are not vault errors', async () => {
    const { reader } = await withReader();
    reader.keyStore.save = async () => {
      throw new Error('full');
    };
    await expect(reader.read()).rejects.toThrow('full');
  });
});
