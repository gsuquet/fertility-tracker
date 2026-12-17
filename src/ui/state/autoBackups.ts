import { createEffect, createSignal, untrack } from 'solid-js';
import {
  addSnapshot,
  isSnapshotDue,
  parseAutoBackupSettings,
  parseSnapshots,
  takeSnapshot,
} from '../../domain/autoBackup';
import type { AutoBackupSettings, Snapshot } from '../../domain/autoBackup';
import { parseObservationData } from '../../domain/storageFormat';
import type { Observation } from '../../types/crms';
import { getTodayStr } from '../../utils/dateUtils';
import { readStorage, removeStorage, writeStorage } from '../../utils/storage';
import { STORAGE_AUTO_BACKUP_KEY, STORAGE_SNAPSHOTS_KEY } from '../../utils/storageKeys';
import type { CycleData } from './cycleData';

export type AutoBackups = ReturnType<typeof createAutoBackups>;

/**
 * Copies of the chart that the browser keeps on its own, the newest first. When the storage is
 * full, the oldest copies go first, so that the chart itself always has room.
 */
export function createAutoBackups(data: Pick<CycleData, 'observations'>) {
  const [settings, setSettings] = createSignal(
    parseAutoBackupSettings(readStorage(STORAGE_AUTO_BACKUP_KEY))
  );
  const [snapshots, setSnapshots] = createSignal(
    parseSnapshots(readStorage(STORAGE_SNAPSHOTS_KEY))
  );

  const keep = (list: Snapshot[]) => {
    let kept = list;
    while (kept.length && !writeStorage(STORAGE_SNAPSHOTS_KEY, JSON.stringify(kept))) {
      kept = kept.slice(0, -1);
    }
    setSnapshots(kept);
  };

  createEffect(
    () => [data.observations(), settings()] as const,
    ([observations, current]) => {
      const today = getTodayStr();
      const kept = untrack(snapshots);
      if (isSnapshotDue(kept, observations, current, today)) {
        keep(addSnapshot(kept, takeSnapshot(observations, today)));
      }
    }
  );

  const change = (next: Partial<AutoBackupSettings>) => {
    const value = { ...settings(), ...next };
    writeStorage(STORAGE_AUTO_BACKUP_KEY, JSON.stringify(value));
    setSettings(value);
  };

  return {
    settings,
    snapshots,
    change,
    /** Deletes every copy: after a delete of all data, the device keeps no copy of the chart. */
    clear() {
      removeStorage(STORAGE_SNAPSHOTS_KEY);
      setSnapshots([]);
    },
    /** The observations of a copy. */
    observationsOf: (snapshot: Snapshot): Observation[] =>
      parseObservationData(snapshot.data)?.observations ?? [],
  };
}
