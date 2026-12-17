import { createMemo } from 'solid-js';
import { groupObservationsIntoCycles } from '../../domain/cycleBoundaryDetector';
import { reprocessObservations, toObservation } from '../../domain/storedObservations';
import type { ObservationInput } from '../../types/crms';
import type { CycleData } from './cycleData';

/** The chart that a partner device reads: the days of the shared chart, which nobody changes here. */
export function createSharedData(own: CycleData, days: () => ObservationInput[] | null) {
  const observations = createMemo(() =>
    reprocessObservations(
      (days() ?? []).map(day => toObservation({ ...day, id: `shared_${day.date}` }))
    )
  );
  const cycles = createMemo(() => groupObservationsIntoCycles(observations()));
  const selectedCycleId = createMemo(() => cycles()[0]?.id ?? 'all');
  return {
    /** True on a device that reads the shared chart of a partner. */
    active: createMemo(() => days() !== null),
    view: { ...own, observations, cycles, selectedCycleId, readOnly: true } satisfies CycleData,
  };
}
