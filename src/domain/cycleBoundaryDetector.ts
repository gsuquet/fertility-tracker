import { BLEEDING_CODES, MENSES_BLEEDING_CODES, isCodeIn } from '../types/crms';
import type { Observation, Cycle } from '../types/crms';
import { getDaysDifference } from '../utils/dateUtils';
import { SAME_BLEEDING_DAYS } from './bleeding';
import { processCycleObservations } from './peakDetector';

const isSameBleeding = (
  earlier: { date: string; bleeding?: string | undefined },
  date: string
): boolean => !!earlier.bleeding && getDaysDifference(earlier.date, date) <= SAME_BLEEDING_DAYS;

/**
 * Helper to check if an observation (or planned observation) on a specific date
 * is the first bleeding day of a series (i.e., has a bleeding code and is preceded by a non-bleeding day, no observation,
 * or a bleeding too long ago to be the same).
 */
export function isFirstBleedingDayOfSeries(
  obsData: { date: string; bleeding?: string | undefined },
  allObservations: Observation[]
): boolean {
  if (!isCodeIn(BLEEDING_CODES, obsData.bleeding)) {
    return false;
  }

  // Find the closest observation before obsData.date
  const priorObs = allObservations
    .filter(o => o.date < obsData.date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];

  return !priorObs || !isSameBleeding(priorObs, obsData.date);
}

type CycleFields = Pick<Observation, 'date' | 'bleeding' | 'isCycleStart'>;

/** True when the bleeding before the day at `index` already is a period, or a confirmed start. */
function continuesPeriod(sorted: readonly CycleFields[], index: number): boolean {
  let { date } = sorted[index] as CycleFields;
  for (let i = index - 1; i >= 0; i--) {
    const earlier = sorted[i] as CycleFields;
    if (!isSameBleeding(earlier, date)) return false;
    if (earlier.isCycleStart || isCodeIn(MENSES_BLEEDING_CODES, earlier.bleeding)) return true;
    date = earlier.date;
  }
  return false;
}

/**
 * True when the day at `index` starts a new cycle. The days are in date order.
 * 1. The answer of the person wins (`isCycleStart`).
 * 2. Otherwise menses bleeding (H, M, L, VL) starts a cycle, unless it continues a period or a
 *    bleeding that the person confirmed as a cycle start, for example a brown first day.
 */
export function startsNewCycle(sorted: readonly CycleFields[], index: number): boolean {
  const day = sorted[index] as CycleFields;
  if (day.isCycleStart !== undefined) return day.isCycleStart;
  return isCodeIn(MENSES_BLEEDING_CODES, day.bleeding) && !continuesPeriod(sorted, index);
}

/**
 * Group a chronological list of observations into distinct menstrual cycles.
 * A new cycle begins whenever a menses phase (Bleeding H, M, L, VL) starts after an infertile/luteal phase,
 * or when an observation is explicitly marked as a cycle start.
 */
export function groupObservationsIntoCycles(observations: Observation[]): Cycle[] {
  // Sort chronological (oldest to newest)
  const sorted = [...observations].sort((a, b) => a.date.localeCompare(b.date));
  const groups: Observation[][] = [];
  for (const [i, obs] of sorted.entries()) {
    if (i === 0 || startsNewCycle(sorted, i)) groups.push([obs]);
    else (groups.at(-1) as Observation[]).push(obs);
  }
  // Return cycles ordered newest to oldest (most recent cycle first)
  return groups.reverse().map(days => {
    const { date } = days[0] as Observation;
    return { id: `cycle_${date}`, startDate: date, observations: processCycleObservations(days) };
  });
}

/** Returns the date of the last observation of a cycle, or its start date when it is empty. */
export function getCycleEndDate(cycle: Cycle): string {
  return cycle.observations.at(-1)?.date ?? cycle.startDate;
}
