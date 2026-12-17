import type { Observation, ObservationInput } from '../types/crms';
import { calculateStamp } from './stampCalculator';
import { formatCodeString } from './codeParser';
import { groupObservationsIntoCycles } from './cycleBoundaryDetector';
import { getTodayStr } from '../utils/dateUtils';
import { DEMO_ID_PREFIX } from './backupReminder';
import { readStorage, removeStorage, writeStorage } from '../utils/storage';
import { parseObservationData } from './storageFormat';
import { markOf } from '../utils/textMark';
import { checkStoredMark } from '../utils/syncTrust';
import {
  STORAGE_OBSERVATIONS_KEY as STORAGE_KEY,
  STORAGE_OBSERVATIONS_MARK_KEY as MARK_KEY,
  STORAGE_RECOVERY_KEY as RECOVERY_KEY,
  STORAGE_SYNC_STATE_KEY as SYNC_STATE_KEY,
  STORAGE_UNDO_KEY as UNDO_KEY,
} from '../utils/storageKeys';

/** A change that replaced the observations and that the saved copy can undo. */
export type DataChange = 'demo' | 'import' | 'merge' | 'clear' | 'earlier';

export const reprocessObservations = (rawObs: Observation[]): Observation[] => {
  const groupedCycles = groupObservationsIntoCycles(rawObs);
  return groupedCycles.flatMap(c => c.observations).sort((a, b) => a.date.localeCompare(b.date));
};

/** The observation of an input, with its stamp and code. A demo day gets a real id. */
export const toObservation = (obsData: ObservationInput): Observation => {
  const date = obsData.date || getTodayStr();
  return {
    // A saved demo day becomes the user's own day, with a real id.
    id:
      obsData.id && !obsData.id.startsWith(DEMO_ID_PREFIX)
        ? obsData.id
        : `obs_${date}_${Date.now()}`,
    date,
    cycleDay: obsData.cycleDay || 1,
    bleeding: obsData.bleeding,
    stretch: obsData.stretch,
    modifiers: obsData.modifiers || [],
    frequency: obsData.frequency,
    symptoms: obsData.symptoms || [],
    intercourse: obsData.intercourse || false,
    notes: obsData.notes || '',
    isManualPeak: obsData.isManualPeak || false,
    isCycleStart: obsData.isCycleStart,
    stamp: calculateStamp(obsData.bleeding, obsData.stretch, obsData.modifiers || []),
    codeString: obsData.codeString || formatCodeString(obsData),
  };
};

/** Clears the manual Peak Day on the other days of the cycle that contains `date`. */
export const keepOneManualPeak = (list: Observation[], date: string): Observation[] => {
  const cycleDates = new Set(
    groupObservationsIntoCycles(list)
      .find(c => c.observations.some(o => o.date === date))
      ?.observations.map(o => o.date)
  );
  return list.map(obs =>
    obs.date !== date && cycleDates.has(obs.date) ? { ...obs, isManualPeak: false } : obs
  );
};

/**
 * Reads the stored observations in either storage format. When the stored text cannot be
 * read, or some of its records fail validation, copies the text to the recovery key if that
 * key is empty, and returns it as `recoveryData`. `recoveryKept` is false when no copy was
 * written: the app must then not save over the original text.
 */
export const readStoredState = () => {
  const raw = readStorage(STORAGE_KEY) ?? '[]';
  const parsed = parseObservationData(raw);
  const keepCopy = () => readStorage(RECOVERY_KEY) === null && writeStorage(RECOVERY_KEY, raw);
  if (parsed === null) {
    return {
      observations: [],
      droppedCount: 0,
      recoveryData: raw,
      recoveryKept: keepCopy(),
      damaged: true,
    };
  }
  const observations = reprocessObservations(parsed.observations);
  const { droppedCount } = parsed;
  if (droppedCount > 0) {
    return {
      observations,
      droppedCount,
      recoveryData: raw,
      recoveryKept: keepCopy(),
      damaged: true,
    };
  }
  // A copy kept in an earlier session: its records give the number of dropped records again.
  const recoveryData = readStorage(RECOVERY_KEY);
  const keptDropped =
    recoveryData === null ? 0 : (parseObservationData(recoveryData)?.droppedCount ?? 0);
  return {
    observations,
    droppedCount: keptDropped,
    recoveryData,
    recoveryKept: true,
    damaged: false,
  };
};

/**
 * The stored state. At a damaged load, without the observations key or without their mark, the
 * sync state goes at once: the next sync is a first sync, and the vault wins on each date (ADR 0012).
 */
export const loadStoredState = () => {
  const stored = readStorage(STORAGE_KEY);
  const state = readStoredState();
  // A missing key also deletes it: after a reload, the key holds '[]' and looks like deleted days.
  // A list without its mark comes from a version without the sync.
  checkStoredMark(stored);
  if (state.damaged || stored === null) removeStorage(SYNC_STATE_KEY);
  return state;
};

/**
 * Writes the observations and their mark. A version from before the sync writes no mark: a mark
 * that is not the mark of the stored text shows a list that the sync must not trust.
 */
export const writeObservations = (text: string): boolean => {
  // A good mark must never go over a list of a writer without the sync
  checkStoredMark(readStorage(STORAGE_KEY));
  if (!writeStorage(STORAGE_KEY, text)) return false;
  writeStorage(MARK_KEY, markOf(text));
  return true;
};

export interface UndoState {
  change: DataChange;
  observations: Observation[];
  persisted: boolean;
}

/** Reads the copy that an earlier session kept before a replacing change. */
export const loadStoredUndo = (): UndoState | null => {
  const saved = parseObservationData(readStorage(UNDO_KEY) ?? 'null');
  return saved ? { change: 'earlier', observations: saved.observations, persisted: true } : null;
};
