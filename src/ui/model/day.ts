import type { Day, NumberedCycle } from '../../domain/cycleDays';
import { cycleDayOf, cycleOn, dayOf } from '../../domain/cycleDays';
import { groupObservationsIntoCycles } from '../../domain/cycleBoundaryDetector';
import { toObservation, withDay } from '../../domain/storedObservations';
import type { Cycle, Observation, ObservationInput } from '../../types/crms';
import type { StampKey } from '../state/nav';

export interface DayView extends Day {
  cycle: NumberedCycle | null;
  cycleDay: number | undefined;
}

export function dayView(observations: Observation[], cycles: Cycle[], date: string): DayView {
  const obs = observations.find(o => o.date === date);
  const cycle = cycleOn(cycles, date);
  return {
    ...dayOf(date, obs, cycle),
    cycle,
    cycleDay: cycle ? cycleDayOf(cycle.cycle, date) : undefined,
  };
}

/** The days of the chart as they show once a day is saved. */
export function chartWith(
  observations: Observation[],
  input: ObservationInput
): (date: string) => DayView {
  const cycles = groupObservationsIntoCycles(withDay(observations, toObservation(input)));
  const days = cycles.flatMap(c => c.observations);
  return date => dayView(days, cycles, date);
}

/** The page of the guide that explains the stamp of a day. */
export const guideKeyOf = (day: Pick<DayView, 'obs' | 'count' | 'kind'>): StampKey => {
  if (day.obs?.isPeakDay) return 'P';
  const keys = { RED: 'R', DARK_GREEN: 'G', WHITE_BABY: 'W', YELLOW: 'Y' } as const;
  if (day.count) return 'L';
  return keys[day.kind as keyof typeof keys] ?? 'E';
};
