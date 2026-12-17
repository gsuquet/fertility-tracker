import type { Cycle, Observation } from '../../types/crms';
import { addDays } from '../../utils/dateUtils';
import type { Phase } from '../model/day';
import { cycleOn, phaseOf, stampKindOf } from '../model/day';
import type { StampKind } from '../components/stamp';

export interface CalendarDay {
  date: string;
  inMonth: boolean;
  obs: Observation | undefined;
  kind: StampKind;
  phase: Phase;
  count: number | null;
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
    const obs = byDate.get(date);
    const cycle = cycleOn(cycles, date);
    const kind = stampKindOf(obs);
    days.push({
      date,
      inMonth: date.startsWith(month),
      obs,
      kind,
      phase: phaseOf(obs, cycle?.peakDate),
      count: kind.startsWith('LIGHT_GREEN') ? Number(kind.slice(-1)) : null,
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
