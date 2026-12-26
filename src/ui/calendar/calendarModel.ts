import type { Day } from '../../domain/cycleDays';
import { cycleOn, dayOf } from '../../domain/cycleDays';
import type { Cycle, Observation } from '../../types/crms';
import { addDays } from '../../utils/dateUtils';

export interface CalendarDay extends Day {
  inMonth: boolean;
  /** The number of the cycle that starts on this day. */
  cycleStart: number | null;
}

/** The weeks of a month, Monday first, with the days of the months around it. */
export function monthDays(
  month: string,
  observations: Observation[],
  cycles: Cycle[]
): CalendarDay[] {
  const first = `${month}-01`;
  const weekday = (new Date(`${first}T12:00:00`).getDay() + 6) % 7;
  const start = addDays(first, -weekday);
  const byDate = new Map(observations.map(o => [o.date, o]));
  const days: CalendarDay[] = [];
  for (let i = 0; i < 42; i++) {
    const date = addDays(start, i);
    if (i % 7 === 0 && i > 0 && !date.startsWith(month)) break;
    const cycle = cycleOn(cycles, date);
    days.push({
      ...dayOf(date, byDate.get(date), cycle?.peakDate, cycle?.peakOpen, cycle?.unusual),
      inMonth: date.startsWith(month),
      cycleStart: cycle && cycle.cycle.startDate === date ? cycle.number : null,
    });
  }
  return days;
}

/** The month before or after, as `YYYY-MM`. */
export function shiftMonth(month: string, by: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const date = new Date(Date.UTC(year, m - 1 + by, 1));
  return date.toISOString().slice(0, 7);
}
