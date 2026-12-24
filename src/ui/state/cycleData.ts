import { createMemo, createSignal, onSettled } from 'solid-js';
import { mergeObservations } from '../../domain/backupImport';
import type { ImportMode } from '../../domain/backupImport';
import { BACKUP_SNOOZE_DAYS, hasUserObservations } from '../../domain/backupReminder';
import { groupObservationsIntoCycles } from '../../domain/cycleBoundaryDetector';
import { buildDemoObservations } from '../../domain/demoData';
import { parseObservationData, serializeObservations } from '../../domain/storageFormat';
import {
  keepOneManualPeak,
  loadStoredState,
  loadStoredUndo,
  reprocessObservations,
  toObservation,
  writeObservations,
} from '../../domain/storedObservations';
import type { DataChange, UndoState } from '../../domain/storedObservations';
import type { Observation, ObservationInput } from '../../types/crms';
import { addDays, getTodayStr } from '../../utils/dateUtils';
import {
  onStorageFailure,
  readStorage,
  removeStorage,
  requestPersistentStorage,
  writeStorage,
} from '../../utils/storage';
import {
  STORAGE_BACKUP_REMINDER_START_KEY as REMINDER_START_KEY,
  STORAGE_BACKUP_SNOOZED_UNTIL_KEY as SNOOZE_KEY,
  STORAGE_LAST_BACKUP_KEY as LAST_BACKUP_KEY,
  STORAGE_LAST_SYNC_KEY as LAST_SYNC_KEY,
  STORAGE_LOG_DRAFT_KEY as LOG_DRAFT_KEY,
  STORAGE_OBSERVATIONS_KEY as STORAGE_KEY,
  STORAGE_RECOVERY_KEY as RECOVERY_KEY,
  STORAGE_UNDO_KEY as UNDO_KEY,
} from '../../utils/storageKeys';
import { checkStoredMark } from '../../utils/syncTrust';

export type CycleData = ReturnType<typeof createCycleData>;

/** The backup reminder starts with the first own observation. */
const startReminder = (list: Observation[]): string | null => {
  const start = readStorage(REMINDER_START_KEY);
  if (start !== null || !hasUserObservations(list)) return start;
  const today = getTodayStr();
  writeStorage(REMINDER_START_KEY, today);
  return today;
};

/** The observations of the device, saved in the browser storage in the format of 1.x. */
export function createCycleData() {
  const initial = loadStoredState();
  let current = initial.observations;
  const [observations, setObservations] = createSignal(current);
  const [recoveryData, setRecoveryData] = createSignal(initial.recoveryData);
  const [undo, setUndo] = createSignal<UndoState | null>(loadStoredUndo());
  const [saveFailed, setSaveFailed] = createSignal(false);
  const [lastBackupDate, setLastBackupDate] = createSignal(readStorage(LAST_BACKUP_KEY));
  const [reminderStart, setReminderStart] = createSignal(startReminder(current));
  const [snoozedUntil, setSnoozedUntil] = createSignal(readStorage(SNOOZE_KEY));
  const [lastSyncDate, setLastSyncDate] = createSignal(readStorage(LAST_SYNC_KEY));
  const [chosenCycle, setChosenCycle] = createSignal<string | null>(null);
  let persistRequested = false;

  const cycles = createMemo(() => groupObservationsIntoCycles(observations()));
  const selectedCycleId = createMemo(() => {
    const chosen = chosenCycle();
    const known = chosen === 'all' || cycles().some(c => c.id === chosen);
    return known ? (chosen as string) : (cycles()[0]?.id ?? 'all');
  });

  const noticeData = (list: Observation[]) => {
    // Ask once, when there is data to keep, so that the browser does not evict it
    if (list.length > 0 && !persistRequested) {
      persistRequested = true;
      void requestPersistentStorage();
    }
    setReminderStart(startReminder(list));
  };
  if (current.length > 0) {
    persistRequested = true;
    void requestPersistentStorage();
  }

  const show = (list: Observation[]) => {
    current = list;
    setObservations(list);
    noticeData(list);
  };
  const save = (list: Observation[]) => {
    setSaveFailed(!writeObservations(serializeObservations(list)));
    show(list);
  };

  const dismissUndo = () => {
    removeStorage(UNDO_KEY);
    setUndo(null);
  };

  /** Keeps the oldest copy for Undo, then replaces the observations. */
  const replace = (change: DataChange, list: Observation[]) => {
    const kept = undo();
    if (kept) {
      setUndo({ ...kept, change });
    } else {
      const persisted = writeStorage(UNDO_KEY, serializeObservations(current));
      setUndo({ change, observations: current, persisted });
    }
    setChosenCycle(null);
    save(reprocessObservations(list));
  };

  onSettled(() => {
    // Another tab saved observations: this tab shows them, and its next sync starts from them
    const onStorage = (event: StorageEvent) => {
      if (event.key === UNDO_KEY && event.newValue === null) setUndo(null);
      if (event.key !== STORAGE_KEY || event.newValue === null) return;
      checkStoredMark(event.newValue);
      const parsed = parseObservationData(event.newValue);
      // A list with records that this version cannot read stays only in the storage
      if (!parsed || parsed.droppedCount > 0) return;
      setUndo(null);
      show(reprocessObservations(parsed.observations));
    };
    window.addEventListener('storage', onStorage);
    const stopFailures = onStorageFailure(key => {
      if (key === STORAGE_KEY) setSaveFailed(true);
    });
    return () => {
      window.removeEventListener('storage', onStorage);
      stopFailures();
    };
  });

  return {
    /** True for the shared chart of a partner, which this device only reads. */
    readOnly: false as boolean,
    observations,
    cycles,
    selectedCycleId,
    selectCycle: (id: string) => setChosenCycle(id),
    recoveryData,
    recoveryKept: initial.recoveryKept,
    droppedCount: initial.droppedCount,
    saveFailed,
    lastBackupDate,
    backupReminderStart: reminderStart,
    backupSnoozedUntil: snoozedUntil,
    lastSyncDate,
    undoChange: () => undo()?.change ?? null,
    undoPersisted: () => undo()?.persisted ?? true,

    saveObservation(input: ObservationInput) {
      dismissUndo();
      const day = toObservation(input);
      const list = [...current.filter(o => o.date !== day.date), day];
      save(reprocessObservations(day.isManualPeak ? keepOneManualPeak(list, day.date) : list));
    },
    /** Puts back the days as they were before a save or a delete: Undo in the toast. */
    restore(list: Observation[]) {
      dismissUndo();
      save(reprocessObservations(list));
    },
    deleteObservation(id: string) {
      dismissUndo();
      save(reprocessObservations(current.filter(o => o.id !== id)));
    },
    exportDataJson: () => serializeObservations(current, 2),
    importDataJson(text: string, mode: ImportMode = 'replace'): boolean {
      const parsed = parseObservationData(text);
      if (!parsed) return false;
      if (mode === 'merge') replace('merge', mergeObservations(current, parsed.observations));
      else replace('import', parsed.observations);
      return true;
    },
    loadDemoData: () => replace('demo', buildDemoObservations(getTodayStr())),
    /** Deletes the days and keeps no copy of them. The caller holds the days for Undo. */
    clearAllData() {
      dismissUndo();
      setChosenCycle(null);
      save([]);
      removeStorage(RECOVERY_KEY);
      removeStorage(LOG_DRAFT_KEY);
      setRecoveryData(null);
    },
    undoLastChange() {
      const kept = undo();
      if (!kept) return;
      setChosenCycle(null);
      save(reprocessObservations(kept.observations));
      dismissUndo();
    },
    dismissUndo,
    dismissRecovery() {
      if (initial.recoveryKept) removeStorage(RECOVERY_KEY);
      setRecoveryData(null);
    },
    markBackedUp() {
      const today = getTodayStr();
      writeStorage(LAST_BACKUP_KEY, today);
      setLastBackupDate(today);
    },
    snoozeBackupReminder() {
      const until = addDays(getTodayStr(), BACKUP_SNOOZE_DAYS);
      writeStorage(SNOOZE_KEY, until);
      setSnoozedUntil(until);
    },
    markSynced() {
      const today = getTodayStr();
      writeStorage(LAST_SYNC_KEY, today);
      setLastSyncDate(today);
    },
    /** Replaces the observations with a sync result. False when the browser refused the write. */
    applySyncedObservations(inputs: ObservationInput[], changed: boolean): boolean {
      // Each date keeps the id of its observation on this device
      const idOf = new Map(current.map(o => [o.date, o.id]));
      const list = reprocessObservations(
        inputs.map(input =>
          toObservation({ ...input, id: input.id ?? idOf.get(input.date as string) })
        )
      );
      if (!writeObservations(serializeObservations(list))) {
        setSaveFailed(true);
        return false;
      }
      // A remote change makes the undo copy old: Undo must not bring it back over the change
      if (changed) dismissUndo();
      show(list);
      return true;
    },
  };
}
