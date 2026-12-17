import { readFileSync } from 'node:fs';
import { serializeObservations } from '../../domain/storageFormat';
import { buildDemoObservations } from '../../domain/demoData';
import { getTodayStr } from '../../utils/dateUtils';
import { STORAGE_OBSERVATIONS_KEY } from '../../utils/storageKeys';
import type { Observation } from '../../types/crms';

/** Saves observations in the browser storage before the app starts. */
export const storeObservations = (list: Partial<Observation>[]) =>
  localStorage.setItem(STORAGE_OBSERVATIONS_KEY, serializeObservations(list as Observation[]));

/** Two full cycles and a third that ends today, with real ids. */
export const storeDemo = () =>
  storeObservations(buildDemoObservations(getTodayStr()).map(o => ({ ...o, id: `obs_${o.date}` })));

/** The chart of the compat files: three cycles that end on 1 December 2026. */
export const storeFixture = () =>
  localStorage.setItem(
    STORAGE_OBSERVATIONS_KEY,
    readFileSync('src/compat/fixtures/storage-v0.json', 'utf8')
  );
