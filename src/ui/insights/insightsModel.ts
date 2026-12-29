import { getMucusScore } from '../../domain/mucusScore';
import type { CycleDay, NumberedCycle, Phase, Run } from '../../domain/cycleDays';
import { daysOfCycle, numberCycles, runsOf } from '../../domain/cycleDays';
import type { Cycle } from '../../types/crms';

export type Scope = 'all' | number;

export interface CycleSummary {
  number: number;
  isLatest: boolean;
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
  const { length, days, peak } = daysOfCycle(cycle, today);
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
export function gaugesOf(cycles: CycleSummary[], chosen: CycleSummary | null): Gauges {
  const completed = cycles.filter(c => !c.isLatest);
  if (!chosen) {
    return {
      length: average(completed.map(c => c.length)),
      afterPeak: average(completed.flatMap(c => (c.afterPeak === null ? [] : [c.afterPeak]))),
      peakDay: average(cycles.flatMap(c => (c.peakDay === null || c.peakOpen ? [] : [c.peakDay]))),
      intercourse: average(completed.map(c => c.intercourse)),
      completed: completed.length,
    };
  }
  return {
    length: chosen.length,
    afterPeak: chosen.afterPeak,
    peakDay: chosen.peakDay,
    intercourse: chosen.intercourse,
    completed: completed.length,
  };
}

/** The days per stamp of the chosen cycle, or of all of them. */
export function stampsOf(cycles: CycleSummary[], chosen: CycleSummary | null) {
  const totals = { R: 0, G: 0, W: 0, L: 0 };
  for (const cycle of chosen ? [chosen] : cycles) {
    for (const key of ['R', 'G', 'W', 'L'] as const) totals[key] += cycle.stamps[key];
  }
  return { totals, total: totals.R + totals.G + totals.W + totals.L };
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
