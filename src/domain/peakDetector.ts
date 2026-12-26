import type { Observation, StampType } from '../types/crms';
import { unusualBleedingDates } from './bleeding';
import { calculateStamp, hasObservationCode, isPeakTypeMucus } from './stampCalculator';
import { getDaysDifference } from '../utils/dateUtils';

/** The days of sticky (6) or tacky (8) mucus before the Peak Day that need a count of three. */
const NON_PEAK_DAYS_TO_COUNT = 3;

/**
 * Calculates Peak Day ('P') and applies the count of three (Light Green 1, 2, 3). By the CrMS rules
 * the count follows the Peak Day, any day of Peak-type mucus, and other fertile mucus before the
 * Peak Day from its third day in the cycle. The rule does not ask for days in a row, so the days add
 * up. It also follows each day of unusual bleeding. The days without a code between two such days count too: nobody knows if they had mucus.
 * Ensures observations are sorted chronologically by date and cycleDay is accurately calculated from start date.
 */
export function processCycleObservations(observations: Observation[]): Observation[] {
  // Sort observations chronologically by date
  const sorted = [...observations].sort((a, b) => a.date.localeCompare(b.date));
  const [first] = sorted;
  if (!first) return [];
  const startDate = first.date;

  // Find Peak Day: the day flagged isManualPeak, else the last day with peak-type mucus
  const manualObsIndex = sorted.findIndex(obs => obs.isManualPeak);
  const peakIndex =
    manualObsIndex !== -1
      ? manualObsIndex
      : sorted.findLastIndex(obs => isPeakTypeMucus(obs.stretch, obs.modifiers || []));

  // Only a day that is otherwise green gets the light green stamp.
  const POST_PEAK_STAMPS = [
    'LIGHT_GREEN_BABY_1',
    'LIGHT_GREEN_BABY_2',
    'LIGHT_GREEN_BABY_3',
  ] as const;
  const unusual = unusualBleedingDates(sorted);
  let countFrom: string | undefined;
  let nonPeakDays = 0;
  let lastNonPeakDate: string | undefined;

  return sorted.map((obs, idx) => {
    const isPeakDay = idx === peakIndex;
    let stamp: StampType = calculateStamp(obs.bleeding, obs.stretch, obs.modifiers || []);

    if (isPeakDay || isPeakTypeMucus(obs.stretch, obs.modifiers || [])) {
      countFrom = obs.date;
      lastNonPeakDate = undefined;
    } else if (stamp === 'WHITE_BABY') {
      nonPeakDays += lastNonPeakDate ? getDaysDifference(lastNonPeakDate, obs.date) : 1;
      lastNonPeakDate = obs.date;
      const isBeforePeak = peakIndex === -1 || idx < peakIndex;
      const counts = isBeforePeak && nonPeakDays >= NON_PEAK_DAYS_TO_COUNT;
      if (counts || unusual.has(obs.date)) countFrom = obs.date;
    } else {
      if (hasObservationCode(obs)) lastNonPeakDate = undefined;
      if (unusual.has(obs.date)) countFrom = obs.date;
      else if (stamp === 'DARK_GREEN' && countFrom) {
        stamp = POST_PEAK_STAMPS[getDaysDifference(countFrom, obs.date) - 1] ?? stamp;
      }
    }

    return {
      ...obs,
      cycleDay: getDaysDifference(startDate, obs.date) + 1,
      stamp,
      isPeakDay,
    };
  });
}
