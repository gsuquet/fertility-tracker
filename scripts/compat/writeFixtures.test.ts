// Writes the golden files of src/compat/fixtures with the code of version 1.70.3.
// Run it once with: WRITE_COMPAT_FIXTURES=1 npx vitest run scripts/compat
// The files then stay as they are: the rewrite must read them and write the same text.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRoot, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { createCycleData } from '../../src/ui/state/cycleData';
import { groupObservationsIntoCycles } from '../../src/domain/cycleBoundaryDetector';
import { buildDemoObservations } from '../../src/domain/demoData';
import { encryptBackup } from '../../src/domain/encryptedBackup';
import { parseObservationData, serializeObservations } from '../../src/domain/storageFormat';
import { createVault } from '../../src/sync/deviceVault';
import type { DeviceRecord, KeyStore } from '../../src/sync/keyStore';
import { runSync } from '../../src/sync/syncRunner';
import { joinMember } from '../../src/test/joinMember';
import { createMemoryKeyStore, createRelayHarness } from '../../src/test/relayHarness';
import type { Observation } from '../../src/types/crms';
import {
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../src/utils/storageKeys';

const OUT = 'src/compat/fixtures';
export const PASSWORD = 'correct horse battery staple';
const SYNC_TIME = 1_764_000_000_000;

/** The text of a storage key after a sync. */
const storedText = (key: string) => localStorage.getItem(key) as string;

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

describe.runIf(process.env.WRITE_COMPAT_FIXTURES)('compat fixtures of 1.70.3', () => {
  it('writes the golden files', async () => {
    mkdirSync(OUT, { recursive: true });
    const write = (name: string, text: string) => writeFileSync(`${OUT}/${name}`, text);
    localStorage.clear();

    // The store calculates the stamps, cycle days and Peak Days, then saves them
    const [data, dispose] = createRoot(dispose => [createCycleData(), dispose] as const);
    const raw = JSON.stringify(rawBackup());
    write('input-backup.json', raw);
    expect(data.importDataJson(raw, 'replace')).toBeDefined();
    flush();
    const stored = localStorage.getItem(STORAGE_OBSERVATIONS_KEY) as string;
    const backup = data.exportDataJson();
    dispose();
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
    // The sync writes only the state and the conflicts: the observations have their own file
    const store = {
      observations: () => observations,
      saveFailed: () => false,
      recoveryData: () => null,
      applySyncedObservations: () => true,
    };
    const run = async (keyStore: KeyStore) =>
      runSync({
        relay: harness.relay,
        keyStore,
        record: await keyStore.load(),
        store,
        now: SYNC_TIME,
        confirmDeletions: async () => true,
      });
    localStorage.clear();
    expect((await run(ownerStore)).status).toBe('synced');
    const ownerStorage = {
      [STORAGE_SYNC_STATE_KEY]: storedText(STORAGE_SYNC_STATE_KEY),
      [STORAGE_SYNC_CONFLICTS_KEY]: storedText(STORAGE_SYNC_CONFLICTS_KEY),
    };
    const reader = await joinMember(harness.relay, ownerStore, 'reader', 'Partner phone');
    localStorage.clear();
    expect((await run(reader.keyStore)).status).toBe('read');
    const readerStorage = {
      [STORAGE_SHARED_CHART_KEY]: storedText(STORAGE_SHARED_CHART_KEY),
      [STORAGE_SHARED_READ_KEY]: storedText(STORAGE_SHARED_READ_KEY),
    };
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
            storage: ownerStorage,
          },
          reader: {
            record: await recordJson((await reader.keyStore.load()) as DeviceRecord),
            storage: readerStorage,
          },
        },
        null,
        1
      )
    );
  });
});
