import { getMucusScore, SCORE_DAYS } from '../../domain/mucusScore';
import type { CycleDay, NumberedCycle, Phase, Run } from '../../domain/cycleDays';
import { daysOfCycle, numberCycles, runsOf } from '../../domain/cycleDays';
import { hasObservationCode } from '../../domain/stampCalculator';
import type { Cycle } from '../../types/crms';

export type Scope = 'all' | number;

export interface CycleSummary {
  number: number;
  isLatest: boolean;
  start: string;
  end: string;
  length: number;
  peakDay: number | null;
  peakDate: string | null;
  /** The Peak Day is not confirmed yet. */
  peakOpen: boolean;
  /**
   * Days after the Peak Day to the end of the cycle, or to today in the current cycle. Null while
   * the Peak Day is not confirmed.
   */
  afterPeak: number | null;
  intercourse: number;
  stamps: { R: number; G: number; W: number; L: number };
  days: CycleDay[];
}

const average = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;

const summarize = (cycle: NumberedCycle, today: string): CycleSummary => {
  const { start, end, length, days, peak } = daysOfCycle(cycle, today);
  const stamps = { R: 0, G: 0, W: 0, L: 0 };
  for (const day of days) {
    if (day.kind === 'RED') stamps.R += 1;
    else if (day.kind === 'DARK_GREEN') stamps.G += 1;
    else if (day.kind === 'WHITE_BABY') stamps.W += 1;
    else if (day.count) stamps.L += 1;
  }
  return {
    number: cycle.number,
    isLatest: cycle.isLatest,
    start,
    end,
    length,
    peakDay: peak ? peak.cycleDay : null,
    peakDate: peak ? peak.date : null,
    peakOpen: cycle.peakOpen,
    afterPeak: peak && !cycle.peakOpen ? length - peak.cycleDay : null,
    intercourse: days.filter(d => d.obs?.intercourse).length,
    stamps,
    days,
  };
};

/** The cycles, newest first, with what the insights show of each. */
export const summarizeCycles = (cycles: Cycle[], today: string) =>
  numberCycles(cycles).map(cycle => summarize(cycle, today));

/** The days of a cycle, grouped into runs of one phase. */
export const spansOf = (cycle: CycleSummary): Run<Phase>[] =>
  runsOf(cycle.days, day => (day.phase === 'post' ? 'dry' : day.phase));

export interface Gauges {
  length: number | null;
  afterPeak: number | null;
  peakDay: number | null;
  intercourse: number | null;
  /** The completed cycles behind the averages. */
  completed: number;
}

/**
 * The four numbers of the insights. For all cycles they are averages: the length, the days after
 * Peak and intercourse use the completed cycles, the Peak Day uses every confirmed one.
 */
export function gaugesOf(cycles: CycleSummary[], scope: Scope): Gauges {
  const completed = cycles.filter(c => !c.isLatest);
  if (scope === 'all') {
    return {
      length: average(completed.map(c => c.length)),
      afterPeak: average(completed.flatMap(c => (c.afterPeak === null ? [] : [c.afterPeak]))),
      peakDay: average(cycles.flatMap(c => (c.peakDay === null || c.peakOpen ? [] : [c.peakDay]))),
      intercourse: average(completed.map(c => c.intercourse)),
      completed: completed.length,
    };
  }
  const cycle = cycles.find(c => c.number === scope) as CycleSummary;
  return {
    length: cycle.length,
    afterPeak: cycle.afterPeak,
    peakDay: cycle.peakDay,
    intercourse: cycle.intercourse,
    completed: completed.length,
  };
}

/** The days per stamp of the cycles in scope. */
export function stampsOf(cycles: CycleSummary[], scope: Scope) {
  const chosen = scope === 'all' ? cycles : cycles.filter(c => c.number === scope);
  const totals = { R: 0, G: 0, W: 0, L: 0 };
  for (const cycle of chosen) {
    for (const key of ['R', 'G', 'W', 'L'] as const) totals[key] += cycle.stamps[key];
  }
  return { totals, total: totals.R + totals.G + totals.W + totals.L };
}

/** The mucus cycle score, or the reason why a cycle has none. */
export type CycleScore =
  | { status: 'noPeak' }
  | { status: 'open' }
  | { status: 'missing'; logged: number }
  | { status: 'ready'; value: number; points: number[]; sum: number };

/**
 * The average mucus score of the Peak Day and the five days before it, from 0 to 16. It waits for a
 * confirmed Peak Day and needs a code on each of the six days: a missing day is never a dry day.
 */
export function cycleScoreOf({ days, peakDay, peakOpen }: CycleSummary): CycleScore {
  if (peakDay === null) return { status: 'noPeak' };
  if (peakOpen) return { status: 'open' };
  const points = days
    .slice(Math.max(0, peakDay - SCORE_DAYS), peakDay)
    .flatMap(({ obs }) => (obs && hasObservationCode(obs) ? [getMucusScore(obs)] : []));
  if (points.length < SCORE_DAYS) return { status: 'missing', logged: points.length };
  const sum = points.reduce((a, b) => a + b, 0);
  return { status: 'ready', value: Math.round((sum / SCORE_DAYS) * 10) / 10, points, sum };
}

export interface Bar {
  cycleDay: number;
  score: number | null;
  peak: boolean;
  /** The day has fertile-type mucus. */
  fertile: boolean;
  /** The score is written over the Peak Day and over the first day of each fertile run. */
  labelled: boolean;
  cell: CycleDay;
}

/** The mucus score of each day of one cycle. */
export function barsOf(cycle: CycleSummary): Bar[] {
  return cycle.days.map((cell, index) => {
    const score = cell.obs ? getMucusScore(cell.obs) : null;
    const peak = !!cell.obs?.isPeakDay;
    const fertile = cell.kind === 'WHITE_BABY';
    const startsRun = fertile && cycle.days[index - 1]?.kind !== 'WHITE_BABY';
    return { cycleDay: cell.cycleDay, score, peak, fertile, labelled: peak || startsRun, cell };
  });
}
