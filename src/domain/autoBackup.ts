import type { Observation } from '../types/crms';
import { hasUserObservations } from './backupReminder';
import { serializeObservations } from './storageFormat';
import { getDaysDifference } from '../utils/dateUtils';

/** The number of automatic copies that the browser keeps. */
export const AUTO_BACKUP_KEEP = 5;
export const AUTO_BACKUP_INTERVALS = [7, 14, 30] as const;
export type AutoBackupInterval = (typeof AUTO_BACKUP_INTERVALS)[number];

export interface AutoBackupSettings {
  on: boolean;
  every: AutoBackupInterval;
}

/** A copy of the chart kept in the browser: the observations as in a backup file. */
export interface Snapshot {
  date: string;
  count: number;
  data: string;
}

const DEFAULTS: AutoBackupSettings = { on: true, every: 7 };

const parse = (text: string | null): unknown => {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
};

export function parseAutoBackupSettings(text: string | null): AutoBackupSettings {
  const value = (parse(text) ?? {}) as Partial<Record<keyof AutoBackupSettings, unknown>>;
  return {
    on: typeof value.on === 'boolean' ? value.on : DEFAULTS.on,
    every: AUTO_BACKUP_INTERVALS.find(n => n === value.every) ?? DEFAULTS.every,
  };
}

const isSnapshot = (value: unknown): value is Snapshot => {
  const s = value as Snapshot | null;
  return typeof s?.date === 'string' && typeof s.count === 'number' && typeof s.data === 'string';
};

export function parseSnapshots(text: string | null): Snapshot[] {
  const value = parse(text);
  return Array.isArray(value) ? value.filter(isSnapshot) : [];
}

export const takeSnapshot = (observations: Observation[], today: string): Snapshot => ({
  date: today,
  count: observations.length,
  data: serializeObservations(observations),
});

/** True when the newest copy is as old as the interval and the chart changed since. */
export function isSnapshotDue(
  snapshots: Snapshot[],
  observations: Observation[],
  settings: AutoBackupSettings,
  today: string
): boolean {
  if (!settings.on || !hasUserObservations(observations)) return false;
  const last = snapshots[0];
  if (!last) return true;
  return (
    getDaysDifference(last.date, today) >= settings.every &&
    last.data !== serializeObservations(observations)
  );
}

export const addSnapshot = (snapshots: Snapshot[], snapshot: Snapshot): Snapshot[] =>
  [snapshot, ...snapshots].slice(0, AUTO_BACKUP_KEEP);
