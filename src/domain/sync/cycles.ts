/** The cycle of each date, from the cycle rules of the application. */
import { startsNewCycle } from '../cycleBoundaryDetector';
import type { SyncDay } from './canonical';

/**
 * The cycle id of each date. Only the bleeding and `isCycleStart` decide the cycles, so the
 * stamps and the Peak Days of `groupObservationsIntoCycles()` are not needed here.
 */
export function cycleOfDates(days: { date: string; day: SyncDay }[]): Map<string, string> {
  const sorted = days
    .map(({ date, day }) => ({ date, bleeding: day.bleeding, isCycleStart: day.isCycleStart }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const cycleOf = new Map<string, string>();
  let cycle = '';
  sorted.forEach(({ date }, index) => {
    if (index === 0 || startsNewCycle(sorted, index)) cycle = `cycle_${date}`;
    cycleOf.set(date, cycle);
  });
  return cycleOf;
}
