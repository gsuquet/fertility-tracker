import type React from 'react';
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from 'react';
import type { Cycle, Observation, ObservationInput } from '../types/crms';
import { groupObservationsIntoCycles } from '../domain/cycleBoundaryDetector';
import { addDays, getTodayStr } from '../utils/dateUtils';
import { BACKUP_SNOOZE_DAYS, hasUserObservations } from '../domain/backupReminder';
import {
  readStorage,
  removeStorage,
  requestPersistentStorage,
  writeStorage,
} from '../utils/storage';
import { buildDemoObservations } from '../domain/demoData';
import { parseObservationData, serializeObservations } from '../domain/storageFormat';
import { mergeObservations } from '../domain/backupImport';
import { checkStoredMark } from '../utils/syncTrust';
import {
  STORAGE_BACKUP_REMINDER_START_KEY as REMINDER_START_KEY,
  STORAGE_BACKUP_SNOOZED_UNTIL_KEY as SNOOZE_KEY,
  STORAGE_LAST_BACKUP_KEY as LAST_BACKUP_KEY,
  STORAGE_LAST_SYNC_KEY as LAST_SYNC_KEY,
  STORAGE_OBSERVATIONS_KEY as STORAGE_KEY,
  STORAGE_RECOVERY_KEY as RECOVERY_KEY,
  STORAGE_UNDO_KEY as UNDO_KEY,
} from '../utils/storageKeys';
import type { ImportMode } from '../domain/backupImport';
import {
  keepOneManualPeak,
  loadStoredState,
  loadStoredUndo,
  reprocessObservations,
  toObservation,
  writeObservations,
} from '../domain/storedObservations';
import type { DataChange, UndoState } from '../domain/storedObservations';

export type { DataChange } from '../domain/storedObservations';

export interface CycleDataContextType {
  observations: Observation[];
  cycles: Cycle[];
  selectedCycleId: string;
  setSelectedCycleId: (id: string) => void;
  saveObservation: (obsData: ObservationInput) => void;
  deleteObservation: (id: string) => void;
  exportDataJson: () => string;
  /** Replaces the observations with a backup, or merges the backup into them. */
  importDataJson: (jsonStr: string, mode?: ImportMode) => boolean;
  clearAllData: () => void;
  loadDemoData: () => void;
  /** The original text of stored data that could not be read, or null. */
  recoveryData: string | null;
  /** True when the recovery key holds a copy of `recoveryData`. */
  recoveryKept: boolean;
  /** The number of stored records that failed validation at load, or 0. */
  droppedCount: number;
  /** True when the browser refused the last write of the observations. */
  saveFailed: boolean;
  /** The date (`YYYY-MM-DD`) of the last JSON backup, or null. */
  lastBackupDate: string | null;
  /** Records today as the date of the last JSON backup. */
  markBackedUp: () => void;
  /** The date of the first load with the backup reminder: the start of the first period. */
  backupReminderStart: string | null;
  /** The backup reminder stays hidden before this date, or null. */
  backupSnoozedUntil: string | null;
  /** Hides the backup reminder for `BACKUP_SNOOZE_DAYS` days. */
  snoozeBackupReminder: () => void;
  /** Deletes the kept copy of the unreadable data, or only hides the notice when there is none. */
  dismissRecovery: () => void;
  /** The last change that the saved copy can undo, or null when there is no copy. */
  undoChange: DataChange | null;
  /** Restores the observations from before the last replacing change. */
  undoLastChange: () => void;
  /** Deletes the copy and keeps the change. */
  dismissUndo: () => void;
  /** False when the browser refused to store the undo copy: undo then works until a reload. */
  undoPersisted: boolean;
  /**
   * Replaces the observations with the result of a sync, and writes them at once. False when the
   * browser refused the write: the observations then do not change.
   */
  applySyncedObservations: (inputs: ObservationInput[], changed: boolean) => boolean;
  /** The date (`YYYY-MM-DD`) of the last sync, or null. */
  lastSyncDate: string | null;
  /** Records today as the date of the last sync. */
  markSynced: () => void;
  /** True for the shared chart of a partner device: no part of the pages changes a day. */
  readOnly: boolean;
}

export interface CycleUiContextType {
  selectedObservation: Observation | null;
  setSelectedObservation: (obs: Observation | null) => void;
  isDrawerOpen: boolean;
  setIsDrawerOpen: (open: boolean) => void;
}

export type CycleContextType = CycleDataContextType & CycleUiContextType;

const CycleDataContext = createContext<CycleDataContextType | undefined>(undefined);
const CycleUiContext = createContext<CycleUiContextType | undefined>(undefined);

export const CycleDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initialState] = useState(loadStoredState);
  const [observations, setObservations] = useState<Observation[]>(initialState.observations);
  const [recoveryData, setRecoveryData] = useState<string | null>(initialState.recoveryData);
  const { recoveryKept, droppedCount } = initialState;
  const [undo, setUndo] = useState<UndoState | null>(loadStoredUndo);
  const [saveFailed, setSaveFailed] = useState(false);
  const [lastBackupDate, setLastBackupDate] = useState(() => readStorage(LAST_BACKUP_KEY));
  const [backupReminderStart, setBackupReminderStart] = useState(() =>
    readStorage(REMINDER_START_KEY)
  );
  const [backupSnoozedUntil, setBackupSnoozedUntil] = useState(() => readStorage(SNOOZE_KEY));
  const [lastSyncDate, setLastSyncDate] = useState(() => readStorage(LAST_SYNC_KEY));
  const persistRequested = useRef(false);
  const fromOtherTab = useRef<Observation[] | null>(null);
  const hasData = observations.length > 0;
  const hasUserData = hasUserObservations(observations);

  const cycles = useMemo(() => groupObservationsIntoCycles(observations), [observations]);
  const [selectedCycleId, setSelectedCycleId] = useState<string>(() => cycles[0]?.id ?? 'all');

  // Fall back to the newest cycle (or 'all') when the selected cycle no longer exists.
  useEffect(() => {
    const isKnown = selectedCycleId === 'all' || cycles.some(c => c.id === selectedCycleId);
    if (!isKnown) {
      setSelectedCycleId(cycles[0]?.id ?? 'all');
    }
  }, [cycles, selectedCycleId]);

  useEffect(() => {
    // Without a recovery copy, keep the unreadable original until the observations change.
    if (!recoveryKept && observations === initialState.observations) return;
    // A list from another tab is already in the storage: a write back could remove its new data
    if (observations === fromOtherTab.current) return;
    setSaveFailed(!writeObservations(serializeObservations(observations)));
  }, [observations, recoveryKept, initialState.observations]);

  // Another tab of the application saved observations: this tab shows them, and a sync in this
  // tab then starts from them, not from an old list.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      // The other tab deleted the undo copy after a change: Undo must not bring back an old list
      if (event.key === UNDO_KEY && event.newValue === null) setUndo(null);
      if (event.key !== STORAGE_KEY || event.newValue === null) return;
      checkStoredMark(event.newValue);
      const parsed = parseObservationData(event.newValue);
      // A list with records that this version cannot read stays only in the storage
      if (!parsed || parsed.droppedCount > 0) return;
      const list = reprocessObservations(parsed.observations);
      fromOtherTab.current = list;
      setUndo(null);
      setObservations(list);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Ask once, when there is data to keep, so that the browser does not evict it.
  useEffect(() => {
    if (!hasData || persistRequested.current) return;
    persistRequested.current = true;
    void requestPersistentStorage();
  }, [hasData]);

  // The reminder period starts with the first real observation (or on upgrade with real data).
  useEffect(() => {
    if (!hasUserData || backupReminderStart !== null) return;
    const today = getTodayStr();
    writeStorage(REMINDER_START_KEY, today);
    setBackupReminderStart(today);
  }, [hasUserData, backupReminderStart]);

  const markBackedUp = useCallback(() => {
    const today = getTodayStr();
    writeStorage(LAST_BACKUP_KEY, today);
    setLastBackupDate(today);
  }, []);

  const snoozeBackupReminder = useCallback(() => {
    const until = addDays(getTodayStr(), BACKUP_SNOOZE_DAYS);
    writeStorage(SNOOZE_KEY, until);
    setBackupSnoozedUntil(until);
  }, []);

  const dismissUndo = useCallback(() => {
    removeStorage(UNDO_KEY);
    setUndo(null);
  }, []);

  const markSynced = useCallback(() => {
    const today = getTodayStr();
    writeStorage(LAST_SYNC_KEY, today);
    setLastSyncDate(today);
  }, []);

  const applySyncedObservations = useCallback(
    (inputs: ObservationInput[], changed: boolean): boolean => {
      // Each date keeps the id of its observation on this device
      const idOf = new Map(observations.map(o => [o.date, o.id]));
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
      setObservations(list);
      return true;
    },
    [observations, dismissUndo]
  );

  const saveObservation = useCallback(
    (obsData: ObservationInput) => {
      // A day saved after a replacing change would be lost on undo, so the copy goes.
      dismissUndo();
      setObservations(prev => {
        const newObs = toObservation(obsData);
        const { date } = newObs;
        const existingIdx = prev.findIndex(o => o.date === date);

        const updatedList = [...prev];
        if (existingIdx !== -1) {
          updatedList[existingIdx] = newObs;
        } else {
          updatedList.push(newObs);
        }

        return reprocessObservations(
          newObs.isManualPeak ? keepOneManualPeak(updatedList, date) : updatedList
        );
      });
    },
    [dismissUndo]
  );

  const deleteObservation = useCallback(
    (id: string) => {
      dismissUndo();
      setObservations(prev => reprocessObservations(prev.filter(o => o.id !== id)));
    },
    [dismissUndo]
  );

  const exportDataJson = useCallback(() => {
    return serializeObservations(observations, 2);
  }, [observations]);

  const applyObservations = useCallback((list: Observation[]) => {
    const processed = reprocessObservations(list);
    setObservations(processed);
    setSelectedCycleId(groupObservationsIntoCycles(processed)[0]?.id ?? 'all');
  }, []);

  /**
   * Keeps a copy of the current observations, then replaces them. An existing copy stays:
   * it holds the oldest data, which a second change must not overwrite.
   */
  const replaceObservations = useCallback(
    (change: DataChange, list: Observation[]) => {
      if (undo) {
        setUndo({ ...undo, change });
      } else {
        const persisted = writeStorage(UNDO_KEY, serializeObservations(observations));
        setUndo({ change, observations, persisted });
      }
      applyObservations(list);
    },
    [undo, observations, applyObservations]
  );

  /** Deletes all observations and the copy of unreadable data. The undo copy stays. */
  const clearAllData = useCallback(() => {
    replaceObservations('clear', []);
    removeStorage(RECOVERY_KEY);
    setRecoveryData(null);
  }, [replaceObservations]);

  const importDataJson = useCallback(
    (jsonStr: string, mode: ImportMode = 'replace'): boolean => {
      const parsed = parseObservationData(jsonStr);
      if (!parsed) return false;
      const validated = parsed.observations;
      if (mode === 'merge') {
        replaceObservations('merge', mergeObservations(observations, validated));
      } else {
        replaceObservations('import', validated);
      }
      return true;
    },
    [observations, replaceObservations]
  );

  const loadDemoData = useCallback(() => {
    replaceObservations('demo', buildDemoObservations(getTodayStr()));
  }, [replaceObservations]);

  const undoLastChange = useCallback(() => {
    if (!undo) return;
    applyObservations(undo.observations);
    dismissUndo();
  }, [undo, applyObservations, dismissUndo]);

  const dismissRecovery = useCallback(() => {
    if (recoveryKept) removeStorage(RECOVERY_KEY);
    setRecoveryData(null);
  }, [recoveryKept]);

  const dataValue = useMemo(
    () => ({
      observations,
      cycles,
      selectedCycleId,
      setSelectedCycleId,
      saveObservation,
      deleteObservation,
      exportDataJson,
      importDataJson,
      clearAllData,
      loadDemoData,
      recoveryData,
      recoveryKept,
      droppedCount,
      saveFailed,
      lastBackupDate,
      markBackedUp,
      backupReminderStart,
      backupSnoozedUntil,
      snoozeBackupReminder,
      dismissRecovery,
      undoChange: undo ? undo.change : null,
      undoLastChange,
      dismissUndo,
      undoPersisted: undo ? undo.persisted : true,
      applySyncedObservations,
      lastSyncDate,
      markSynced,
      readOnly: false,
    }),
    [
      observations,
      cycles,
      selectedCycleId,
      saveObservation,
      deleteObservation,
      exportDataJson,
      importDataJson,
      clearAllData,
      loadDemoData,
      recoveryData,
      recoveryKept,
      droppedCount,
      saveFailed,
      lastBackupDate,
      markBackedUp,
      backupReminderStart,
      backupSnoozedUntil,
      snoozeBackupReminder,
      dismissRecovery,
      undo,
      undoLastChange,
      dismissUndo,
      applySyncedObservations,
      lastSyncDate,
      markSynced,
    ]
  );

  return <CycleDataContext.Provider value={dataValue}>{children}</CycleDataContext.Provider>;
};

const doNothing = () => {};

/**
 * The data of the pages for the shared chart of a partner device, or null without a shared chart.
 * See docs/reference/screens/shared-chart.md.
 */
export function useSharedCycleData(inputs: ObservationInput[] | null): CycleDataContextType | null {
  const own = useCycleData();
  // Null: the newest cycle, until the user selects a cycle
  const [selected, setSelected] = useState<string | null>(null);
  const observations = useMemo(
    () =>
      inputs &&
      reprocessObservations(inputs.map(day => toObservation({ ...day, id: `shared_${day.date}` }))),
    [inputs]
  );
  const cycles = useMemo(
    () => (observations ? groupObservationsIntoCycles(observations) : []),
    [observations]
  );
  return useMemo(() => {
    if (!observations) return null;
    const known = selected === 'all' || cycles.some(cycle => cycle.id === selected);
    return {
      ...own,
      observations,
      cycles,
      selectedCycleId: known ? (selected as string) : (cycles[0]?.id ?? 'all'),
      setSelectedCycleId: setSelected,
      saveObservation: doNothing,
      deleteObservation: doNothing,
      readOnly: true,
    };
  }, [own, observations, cycles, selected]);
}

/** Gives the data of the shared chart to its children. Without it, the children keep the own data. */
export const CycleDataOverride: React.FC<{
  value: CycleDataContextType | null;
  children: React.ReactNode;
}> = ({ value, children }) =>
  value ? (
    <CycleDataContext.Provider value={value}>{children}</CycleDataContext.Provider>
  ) : (
    children
  );

export const CycleUiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [selectedObservation, setSelectedObservation] = useState<Observation | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const uiValue = useMemo(
    () => ({
      selectedObservation,
      setSelectedObservation,
      isDrawerOpen,
      setIsDrawerOpen,
    }),
    [selectedObservation, isDrawerOpen]
  );

  return <CycleUiContext.Provider value={uiValue}>{children}</CycleUiContext.Provider>;
};

export const CycleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <CycleDataProvider>
      <CycleUiProvider>{children}</CycleUiProvider>
    </CycleDataProvider>
  );
};

export const useCycleData = () => {
  const context = useContext(CycleDataContext);
  if (!context) throw new Error('useCycleData must be used within CycleProvider');
  return context;
};

export const useCycleUi = () => {
  const context = useContext(CycleUiContext);
  if (!context) throw new Error('useCycleUi must be used within CycleProvider');
  return context;
};

export const useCycle = (): CycleContextType => {
  const data = useCycleData();
  const ui = useCycleUi();
  return { ...data, ...ui };
};
