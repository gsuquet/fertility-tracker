// The golden files of src/compat/fixtures come from version 1.70.3 (scripts/compat).
// Existing users keep their data only while each of these tests passes: never change a fixture.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { createRoot, flush } from 'solid-js';
import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CycleProvider, useCycleData } from '../../context/CycleContext';
import { groupObservationsIntoCycles } from '../../domain/cycleBoundaryDetector';
import { decryptBackup, parseEncryptedBackup } from '../../domain/encryptedBackup';
import { parseObservationData, serializeObservations } from '../../domain/storageFormat';
import { parseSyncState, serializeSyncState } from '../../domain/sync/syncStorage';
import { parseVaultDays, serializeVaultDays } from '../../domain/sync/vaultContent';
import { openSession, vaultStoreOf } from '../../sync/deviceVault';
import type { DeviceRecord } from '../../sync/keyStore';
import { recoverWithCode } from '../../sync/membership';
import { finishSync, readShared, runSync } from '../../sync/syncRunner';
import type { SyncStorage } from '../../sync/syncRunner';
import { createMemoryKeyStore, createRelayHarness } from '../../test/relayHarness';
import type { Observation } from '../../types/crms';
import { createCycleData } from '../../ui/state/cycleData';
import {
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../utils/storageKeys';

const fixture = (name: string) => readFileSync(`src/compat/fixtures/${name}`, 'utf8');
const PASSWORD = 'correct horse battery staple';

interface StoredRecord extends Omit<DeviceRecord, 'privateKey'> {
  privateKey: JsonWebKey;
}
interface SyncFixture {
  recoveryCode: string;
  syncTime: number;
  relay: Record<string, { value: string; etag: string; customMetadata: Record<string, string> }>;
  owner: { record: StoredRecord; storage: Record<string, string> };
  reader: { record: StoredRecord; storage: Record<string, string> };
}
const sync = JSON.parse(fixture('sync.json')) as SyncFixture;

const storedObservations = () =>
  parseObservationData(fixture('storage-v0.json'))?.observations as Observation[];

const memoryStorage = (
  initial: Record<string, string>
): SyncStorage & { items: Map<string, string> } => {
  const items = new Map(Object.entries(initial));
  return {
    items,
    read: key => items.get(key) ?? null,
    write: (key, value) => {
      items.set(key, value);
      return true;
    },
    remove: key => {
      items.delete(key);
    },
  };
};

/** The relay with the objects of the fixture, and a device with its stored key. */
const relayWithFixture = () => {
  const harness = createRelayHarness();
  for (const [key, stored] of Object.entries(sync.relay)) {
    harness.objects.set(key, { ...stored, etag: `fixture-${stored.etag}` });
  }
  return harness;
};
const deviceRecord = async ({ privateKey, ...record }: StoredRecord): Promise<DeviceRecord> => ({
  ...record,
  // The fixture keeps the key in JWK. The device keeps it in IndexedDB, not extractable
  privateKey: await crypto.subtle.importKey(
    'jwk',
    privateKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  ),
});

type CycleData = ReturnType<typeof useCycleData>;
const probed: { cycle: CycleData | null } = { cycle: null };
const Probe = () => {
  probed.cycle = useCycleData();
  return null;
};

describe('data of version 1.70.3', () => {
  it('reads the browser storage in format 0 and 1, and writes the same text', () => {
    const observations = storedObservations();
    expect(observations).toHaveLength(55);
    expect(parseObservationData(fixture('storage-v1.json'))?.observations).toEqual(observations);
    // The provider adds the Peak Days again after a read, so only the read and the write of format 1
    // give the same text without it
    expect(serializeObservations(observations, undefined, 1)).toBe(fixture('storage-v1.json'));
  });

  it.each(['input-backup.json', 'backup.ftbackup', 'storage-v1.json'])(
    'calculates the same stamps, cycle days and Peak Days from %s',
    async name => {
      localStorage.clear();
      render(createElement(CycleProvider, null, createElement(Probe)));
      await act(async () => {
        probed.cycle?.importDataJson(fixture(name), 'replace');
      });
      expect(localStorage.getItem(STORAGE_OBSERVATIONS_KEY)).toBe(fixture('storage-v0.json'));
      expect(probed.cycle?.exportDataJson()).toBe(fixture('backup.ftbackup'));
      const cycles = groupObservationsIntoCycles(storedObservations()).map(c => ({
        id: c.id,
        startDate: c.startDate,
        days: c.observations.map(o => [o.date, o.cycleDay, o.stamp, o.codeString, !!o.isPeakDay]),
      }));
      expect(cycles).toEqual(JSON.parse(fixture('cycles.json')));
    }
  );

  it.each(['input-backup.json', 'backup.ftbackup', 'storage-v1.json'])(
    'calculates the same data from %s in the Solid store',
    name => {
      localStorage.clear();
      const [data, dispose] = createRoot(dispose => [createCycleData(), dispose] as const);
      expect(data.importDataJson(fixture(name), 'replace')).toBe(true);
      flush();
      expect(localStorage.getItem(STORAGE_OBSERVATIONS_KEY)).toBe(fixture('storage-v0.json'));
      expect(data.exportDataJson()).toBe(fixture('backup.ftbackup'));
      dispose();
      localStorage.setItem(STORAGE_OBSERVATIONS_KEY, fixture('storage-v1.json'));
      createRoot(dispose => {
        expect(serializeObservations(createCycleData().observations())).toBe(
          fixture('storage-v0.json')
        );
        dispose();
      });
    }
  );

  it('restores the plain and the encrypted backup, and writes the same backup', async () => {
    const observations = storedObservations();
    expect(parseObservationData(fixture('backup.ftbackup'))?.observations).toEqual(observations);
    const encrypted = parseEncryptedBackup(fixture('backup-encrypted.ftbackup'));
    expect(encrypted).not.toBeNull();
    expect(await decryptBackup(encrypted as NonNullable<typeof encrypted>, PASSWORD)).toBe(
      fixture('backup.ftbackup')
    );
  });

  it('keeps the sync state and the shared chart readable', () => {
    const state = sync.owner.storage[STORAGE_SYNC_STATE_KEY] as string;
    const parsed = parseSyncState(state);
    expect(parsed?.member).toBe(sync.owner.record.memberId);
    expect(serializeSyncState(parsed as NonNullable<typeof parsed>)).toBe(state);
    const shared = sync.reader.storage[STORAGE_SHARED_CHART_KEY] as string;
    expect(serializeVaultDays(parseVaultDays(JSON.parse(shared)) ?? [])).toBe(shared);
  });

  it('opens the vault and syncs with the stored keys and state', async () => {
    const { relay } = relayWithFixture();
    const keyStore = createMemoryKeyStore(await deviceRecord(sync.owner.record));
    const session = await openSession(relay, keyStore, (await keyStore.load()) as DeviceRecord);
    expect(session.days.map(d => d.date)).toHaveLength(55);

    const observations = storedObservations();
    const storage = memoryStorage(sync.owner.storage);
    const input = {
      relay,
      keyStore,
      storage,
      observationsMissing: false,
      recoveryData: false,
      saveFailed: false,
      confirmDeletions: async () => true,
    };
    const same = await runSync({ ...input, observations, now: sync.syncTime + 1_000 });
    expect(same.status === 'synced' && same.changed).toBe(false);

    // A new day goes to the vault, so a device of the old version reads it
    const added = [
      ...observations,
      { ...(observations.at(-1) as Observation), id: 'obs_new', date: '2026-12-02', notes: 'new' },
    ];
    const result = await runSync({ ...input, observations: added, now: sync.syncTime + 2_000 });
    expect(result.status).toBe('synced');
    expect(
      finishSync(result, { storage, sent: added, current: added, applyObservations: () => true })
    ).toBe(true);
    const store = vaultStoreOf(relay, keyStore, (await keyStore.load()) as DeviceRecord);
    expect((await store.read())?.days.find(d => d.date === '2026-12-02')?.day?.notes).toBe('new');
  });

  it('gives the reader the shared chart, and recovers with the recovery code', async () => {
    const { relay } = relayWithFixture();
    const readerStore = createMemoryKeyStore(await deviceRecord(sync.reader.record));
    const storage = memoryStorage({});
    const read = await readShared(
      relay,
      readerStore,
      (await readerStore.load()) as DeviceRecord,
      storage
    );
    expect(read.saved).toBe(true);
    expect(storage.read(STORAGE_SHARED_CHART_KEY)).toBe(
      sync.reader.storage[STORAGE_SHARED_CHART_KEY]
    );

    const recovered = await recoverWithCode(
      relay,
      createMemoryKeyStore(),
      sync.recoveryCode,
      'New phone'
    );
    expect(recovered.record.vaultId).toBe(sync.owner.record.vaultId);
  });
});
