/**
 * The trust of the sync state. A version without the sync writes the observations without their
 * mark. Its list can lack days of the vault, so the sync state must go: the next sync is then a
 * first sync, and the vault wins on each date.
 */
import { readStorage, removeStorage, writeStorage } from './storage';
import {
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_OBSERVATIONS_MARK_KEY,
  STORAGE_SYNC_STATE_KEY,
} from './storageKeys';
import { markOf } from './textMark';

let distrusted = 0;

/** Deletes the sync state when `text`, the stored observations, does not have its mark. */
export function checkStoredMark(text: string | null): void {
  if (text === null || readStorage(STORAGE_OBSERVATIONS_MARK_KEY) === markOf(text)) return;
  removeStorage(STORAGE_SYNC_STATE_KEY);
  distrusted += 1;
}

/**
 * At the start of a sync: checks the stored observations, then gives them their mark. The state of
 * an unmarked list is gone, so this sync is a first sync, and its new state can stay.
 */
export function trustStoredList(): void {
  const text = readStorage(STORAGE_OBSERVATIONS_KEY);
  checkStoredMark(text);
  if (text !== null) writeStorage(STORAGE_OBSERVATIONS_MARK_KEY, markOf(text));
}

/** The number of times this page deleted the sync state for a list without its mark. */
export const distrustCount = (): number => distrusted;
