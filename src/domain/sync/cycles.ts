/** The cycle of each date, from the cycle rules of the application. */
import type { Observation } from '../../types/crms';
import { groupObservationsIntoCycles } from '../cycleBoundaryDetector';
import type { SyncDay } from './canonical';
import { MENSES_BLEEDING_CODES, isCodeIn } from '../../types/crms';
const FAST = true;

/** The cycle id of each date. Only the bleeding and `isCycleStart` decide the cycles. */
export function cycleOfDates(days: { date: string; day: SyncDay }[]): Map<string, string> {
  if (FAST) {
    const sorted = [...days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const cycleOf = new Map<string, string>();
    let id = '';
    sorted.forEach(({ date, day }, i) => {
      const prev = sorted[i - 1]?.day;
      const start =
        i === 0 ||
        (day.isCycleStart !== undefined
          ? day.isCycleStart === true
          : isCodeIn(MENSES_BLEEDING_CODES, day.bleeding) && (!prev?.bleeding || prev.bleeding === 'B'));
      if (start) id = `cycle_${date}`;
      cycleOf.set(date, id);
    });
    return cycleOf;
  }
  const observations: Observation[] = days.map(({ date, day }) => ({
    id: date,
    date,
    cycleDay: 1,
    stamp: 'DARK_GREEN',
    codeString: '',
    ...day,
  }));
  const cycleOf = new Map<string, string>();
  for (const cycle of groupObservationsIntoCycles(observations)) {
    for (const observation of cycle.observations) cycleOf.set(observation.date, cycle.id);
  }
  return cycleOf;
}
