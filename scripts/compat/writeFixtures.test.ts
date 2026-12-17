// Writes the golden files of src/compat/fixtures with the code of version 1.70.3.
// Run it once with: WRITE_COMPAT_FIXTURES=1 npx vitest run scripts/compat
// The files then stay as they are: the rewrite must read them and write the same text.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createElement } from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CycleProvider, useCycleData } from '../../src/context/CycleContext';
import { groupObservationsIntoCycles } from '../../src/domain/cycleBoundaryDetector';
import { buildDemoObservations } from '../../src/domain/demoData';
import { encryptBackup } from '../../src/domain/encryptedBackup';
import { parseObservationData, serializeObservations } from '../../src/domain/storageFormat';
import { createVault } from '../../src/sync/deviceVault';
import type { DeviceRecord } from '../../src/sync/keyStore';
import { finishSync, readShared, runSync } from '../../src/sync/syncRunner';
import type { SyncStorage } from '../../src/sync/syncRunner';
import { joinMember } from '../../src/test/joinMember';
import { createMemoryKeyStore, createRelayHarness } from '../../src/test/relayHarness';
import type { Observation } from '../../src/types/crms';
import { STORAGE_OBSERVATIONS_KEY } from '../../src/utils/storageKeys';

const OUT = 'src/compat/fixtures';
export const PASSWORD = 'correct horse battery staple';
const SYNC_TIME = 1_764_000_000_000;

const memoryStorage = (): SyncStorage & { items: Map<string, string> } => {
  const items = new Map<string, string>();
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

/** A user chart: the demo days with real ids, a gap, notes, a manual Peak Day and a set start. */
const rawBackup = (): Partial<Observation>[] =>
  buildDemoObservations('2026-12-01')
    .filter(o => o.date !== '2026-11-20')
    .map((o, i) => {
      const day: Partial<Observation> = {
        id: `obs_${o.date}_${1_760_000_000_000 + i}`,
        date: o.date,
        bleeding: o.bleeding,
        stretch: o.stretch,
        modifiers: o.modifiers,
        frequency: o.frequency,
        symptoms: o.symptoms,
        intercourse: o.intercourse,
        notes: o.notes,
      };
      if (o.date === '2026-10-20') return { ...day, notes: 'Douleur côté droit, fatiguée 😴' };
      if (o.date === '2026-11-17') return { ...day, isManualPeak: true };
      if (o.date === '2026-11-03') return { ...day, bleeding: 'B', symptoms: ['RAP'] };
      if (o.date === '2026-10-08') return { ...day, isCycleStart: true };
      return day;
    });

const exportJwk = async (key: CryptoKey) => crypto.subtle.exportKey('jwk', key);
const recordJson = async (record: DeviceRecord) => ({
  ...record,
  privateKey: await exportJwk(record.privateKey),
});

type CycleData = ReturnType<typeof useCycleData>;
const probed: { cycle: CycleData | null } = { cycle: null };
const Probe = () => {
  probed.cycle = useCycleData();
  return null;
};

describe.runIf(process.env.WRITE_COMPAT_FIXTURES)('compat fixtures of 1.70.3', () => {
  it('writes the golden files', async () => {
    mkdirSync(OUT, { recursive: true });
    const write = (name: string, text: string) => writeFileSync(`${OUT}/${name}`, text);
    localStorage.clear();

    // The provider calculates the stamps, cycle days and Peak Days, then saves them
    render(createElement(CycleProvider, null, createElement(Probe)));
    const raw = JSON.stringify(rawBackup());
    write('input-backup.json', raw);
    await act(async () => {
      expect(probed.cycle?.importDataJson(raw, 'replace')).toBe(true);
    });
    const stored = localStorage.getItem(STORAGE_OBSERVATIONS_KEY) as string;
    const backup = (probed.cycle as CycleData).exportDataJson();
    write('storage-v0.json', stored);
    write('backup.ftbackup', backup);
    const observations = parseObservationData(stored)?.observations as Observation[];
    write('storage-v1.json', serializeObservations(observations, undefined, 1));
    write('backup-encrypted.ftbackup', await encryptBackup(backup, PASSWORD));
    write(
      'cycles.json',
      JSON.stringify(
        groupObservationsIntoCycles(observations).map(c => ({
          id: c.id,
          startDate: c.startDate,
          days: c.observations.map(o => [o.date, o.cycleDay, o.stamp, o.codeString, !!o.isPeakDay]),
        })),
        null,
        1
      )
    );

    // Sync: the device keys are made extractable only to write them in the fixture
    const generateKey = crypto.subtle.generateKey.bind(crypto.subtle);
    crypto.subtle.generateKey = ((
      algorithm: AlgorithmIdentifier,
      _e: boolean,
      usages: KeyUsage[]
    ) => generateKey(algorithm, true, usages)) as typeof crypto.subtle.generateKey;
    const harness = createRelayHarness();
    const ownerStore = createMemoryKeyStore();
    const { recoveryCode } = await createVault(harness.relay, ownerStore, 'Phone');
    const ownerStorage = memoryStorage();
    const result = await runSync({
      relay: harness.relay,
      keyStore: ownerStore,
      storage: ownerStorage,
      observations,
      observationsMissing: false,
      recoveryData: false,
      saveFailed: false,
      now: SYNC_TIME,
      confirmDeletions: async () => true,
    });
    expect(result.status).toBe('synced');
    finishSync(result, {
      storage: ownerStorage,
      sent: observations,
      current: observations,
      applyObservations: () => true,
    });
    const reader = await joinMember(harness.relay, ownerStore, 'reader', 'Partner phone');
    const readerStorage = memoryStorage();
    expect(
      (await readShared(harness.relay, reader.keyStore, reader.record, readerStorage)).saved
    ).toBe(true);
    crypto.subtle.generateKey = generateKey;

    write(
      'sync.json',
      JSON.stringify(
        {
          recoveryCode,
          syncTime: SYNC_TIME,
          relay: Object.fromEntries(harness.objects),
          owner: {
            record: await recordJson((await ownerStore.load()) as DeviceRecord),
            storage: Object.fromEntries(ownerStorage.items),
          },
          reader: {
            record: await recordJson((await reader.keyStore.load()) as DeviceRecord),
            storage: Object.fromEntries(readerStorage.items),
          },
        },
        null,
        1
      )
    );
  });
});
