import type { Observation } from '../types/crms';
import { addDays, getDaysDifference } from '../utils/dateUtils';
import { hasBloodInMucus, hasObservationCode } from './stampCalculator';

/**
 * What the bleeding of a day is:
 * - `period`: it belongs to the bleeding that starts the cycle.
 * - `unusual`: it belongs to a bleeding that starts no cycle.
 * - `unusualInPeriod`: the person marked this day of the period as unusual.
 */
export type BleedingKind = 'period' | 'unusual' | 'unusualInPeriod';

/**
 * Bleeding days that are at most this number of days apart are the same bleeding: the person did not
 * log the days between them. After a longer time, it is another bleeding.
 */
export const SAME_BLEEDING_DAYS = 7;

/**
 * The kind of each bleeding day of one cycle, by date. `isCycleStart: false` is the answer "not my
 * period", so no other field is needed. Brown or red mucus is bleeding too, but it does not start a
 * period. The observations are in the order of their dates.
 */
export function bleedingKinds(observations: Observation[]): Map<string, BleedingKind> {
  const kinds = new Map<string, BleedingKind>();
  let run: 'period' | 'unusual' | null = null;
  let last = '';
  observations.forEach((obs, index) => {
    if (!obs.bleeding && !hasBloodInMucus(obs.modifiers)) {
      // A day without a code does not tell if the bleeding went on
      if (hasObservationCode(obs)) run = null;
      return;
    }
    if (last && getDaysDifference(last, obs.date) > SAME_BLEEDING_DAYS) run = null;
    last = obs.date;
    const isMarked = obs.isCycleStart === false;
    run ??= index === 0 && obs.bleeding && !isMarked ? 'period' : 'unusual';
    kinds.set(obs.date, run === 'period' && isMarked ? 'unusualInPeriod' : run);
  });
  return kinds;
}

/** The dates of a cycle with unusual bleeding: a count of three follows them. */
export const unusualBleedingDates = (observations: Observation[]): Set<string> =>
  new Set(
    [...bleedingKinds(observations)].flatMap(([date, kind]) => (kind === 'period' ? [] : date))
  );

/** The unusual bleeding day that a day of the count of three follows. */
export const countedBleeding = (
  date: string,
  count: number | null,
  unusual: ReadonlySet<string> | undefined
): string | null => {
  if (!count) return null;
  const from = addDays(date, -count);
  return unusual?.has(from) ? from : null;
};
