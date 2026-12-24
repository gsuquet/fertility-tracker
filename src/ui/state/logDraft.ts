import { parseObservationData, serializeObservations } from '../../domain/storageFormat';
import type { Observation } from '../../types/crms';
import { readStorage, removeStorage, writeStorage } from '../../utils/storage';
import { STORAGE_LOG_DRAFT_KEY } from '../../utils/storageKeys';

/** Keeps the day of the open form while the app is locked. The lock encrypts it. */
export const keepLogDraft = (day: Observation) =>
  writeStorage(STORAGE_LOG_DRAFT_KEY, serializeObservations([day]));

/** The day that was in the form when the app locked. It leaves the storage: the form has it. */
export function takeLogDraft(): Observation | null {
  const text = readStorage(STORAGE_LOG_DRAFT_KEY);
  if (text === null) return null;
  removeStorage(STORAGE_LOG_DRAFT_KEY);
  return parseObservationData(text)?.observations[0] ?? null;
}
