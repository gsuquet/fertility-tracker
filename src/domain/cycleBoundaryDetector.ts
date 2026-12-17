import { BLEEDING_CODES, MENSES_BLEEDING_CODES, isCodeIn } from '../types/crms';
import type { Observation, Cycle } from '../types/crms';
import { getDaysDifference } from '../utils/dateUtils';
import { processCycleObservations } from './peakDetector';

/**
 * Helper to check if an observation (or planned observation) on a specific date
 * is the first bleeding day of a series (i.e., has a bleeding code and is preceded by a non-bleeding day or no observation).
 */
export function isFirstBleedingDayOfSeries(
  obsData: { date: string; bleeding?: string | undefined },
  allObservations: Observation[]
): boolean {
  if (!isCodeIn(BLEEDING_CODES, obsData.bleeding)) {
    return false;
  }

  // Filter out the current observation date if updating existing
  const otherObs = allObservations.filter(o => o.date !== obsData.date);

  // Find the closest observation before obsData.date
  const priorObs = otherObs
    .filter(o => o.date < obsData.date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];

  // If there is no prior observation, or if prior observation had no bleeding
  if (!priorObs || !priorObs.bleeding) {
    return true;
  }

  return false;
}

type CycleFields = Pick<Observation, 'bleeding' | 'isCycleStart'>;

/**
 * True when the day starts a new cycle after the day before it:
 * 1. Explicitly marked as manual cycle start (isCycleStart === true) -> true
 * 2. Explicitly marked as NOT cycle start (isCycleStart === false) -> false
 * 3. Otherwise default: Menses bleeding (H, M, L, VL) following non-bleeding or dry days
 */
export function startsNewCycle(day: CycleFields, previous: CycleFields | undefined): boolean {
  if (day.isCycleStart !== undefined) return day.isCycleStart;
  return (
    isCodeIn(MENSES_BLEEDING_CODES, day.bleeding) &&
    (!previous?.bleeding || previous.bleeding === 'B')
  );
}

/**
 * Group a chronological list of observations into distinct menstrual cycles.
 * A new cycle begins whenever a menses phase (Bleeding H, M, L, VL) starts after an infertile/luteal phase,
 * or when an observation is explicitly marked as a cycle start.
 */
export function groupObservationsIntoCycles(observations: Observation[]): Cycle[] {
  // Sort chronological (oldest to newest)
  const sorted = [...observations].sort((a, b) => a.date.localeCompare(b.date));
  const [first] = sorted;
  if (!first) return [];

  const cycles: Cycle[] = [];
  let currentCycleObs: Observation[] = [];
  let currentCycleStartDate = first.date;

  for (const [i, obs] of sorted.entries()) {
    const isNewCycle = i > 0 && startsNewCycle(obs, sorted[i - 1]);

    if (isNewCycle && currentCycleObs.length > 0) {
      // Process and save previous cycle
      const processedPrev = processCycleObservations(currentCycleObs);
      cycles.push({
        id: `cycle_${currentCycleStartDate}`,
        startDate: currentCycleStartDate,
        observations: processedPrev,
      });

      // Start new cycle
      currentCycleObs = [obs];
      currentCycleStartDate = obs.date;
    } else {
      currentCycleObs.push(obs);
    }
  }

  // Save final current cycle (always non-empty: the first observation starts it)
  cycles.push({
    id: `cycle_${currentCycleStartDate}`,
    startDate: currentCycleStartDate,
    observations: processCycleObservations(currentCycleObs),
  });

  // Return cycles ordered newest to oldest (most recent cycle first)
  return cycles.reverse();
}

/** Returns the date of the last observation of a cycle, or its start date when it is empty. */
export function getCycleEndDate(cycle: Cycle): string {
  return cycle.observations.at(-1)?.date ?? cycle.startDate;
}

/**
 * Returns the cycle day of a date from the start of the last cycle that starts on or before it,
 * or undefined for a date before the first cycle. The date does not need an observation.
 */
export function getCycleDayOn(cycles: Cycle[], date: string): number | undefined {
  // ISO dates sort as text
  const lastStart = cycles
    .map(c => c.startDate)
    .filter(start => start <= date)
    .sort()
    .at(-1);
  return lastStart ? getDaysDifference(lastStart, date) + 1 : undefined;
}
