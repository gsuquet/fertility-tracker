import { getMucusScore } from '../../domain/mucusScore';
import type { Cycle } from '../../types/crms';
import { getDaysDifference } from '../../utils/dateUtils';
import type { ChartCell, ChartRow } from '../chart/chartModel';
import { buildChart } from '../chart/chartModel';
import type { Phase } from '../model/day';

export type Scope = 'all' | number;

export interface CycleSummary {
  number: number;
  isLatest: boolean;
  start: string;
  end: string;
  length: number;
  peakDay: number | null;
  peakDate: string | null;
  /** Days after the Peak Day to the end of the cycle, or to today in the current cycle. */
  afterPeak: number | null;
  intercourse: number;
  stamps: { R: number; G: number; W: number; L: number };
  days: ChartCell[];
}

export interface Span {
  phase: Phase;
  from: number;
  to: number;
}

const average = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;

const summarize = (row: ChartRow): CycleSummary => {
  const days = row.cells.filter((c): c is ChartCell => 'date' in c);
  const peak = days.find(d => d.obs?.isPeakDay);
  const stamps = { R: 0, G: 0, W: 0, L: 0 };
  for (const day of days) {
    if (day.kind === 'RED') stamps.R += 1;
    else if (day.kind === 'DARK_GREEN') stamps.G += 1;
    else if (day.kind === 'WHITE_BABY') stamps.W += 1;
    else if (day.count) stamps.L += 1;
  }
  return {
    number: row.number,
    isLatest: row.isLatest,
    start: row.start,
    end: row.end,
    length: row.length,
    peakDay: peak ? peak.cycleDay : null,
    peakDate: peak ? peak.date : null,
    afterPeak: peak ? getDaysDifference(peak.date, row.end) : null,
    intercourse: days.filter(d => d.obs?.intercourse).length,
    stamps,
    days,
  };
};

/** The cycles, newest first, with what the insights show of each. */
export const summarizeCycles = (cycles: Cycle[], today: string) =>
  buildChart(cycles, today, 'day').rows.map(summarize);

/** The days of a cycle, grouped into runs of one phase. */
export function spansOf(cycle: CycleSummary): Span[] {
  const spans: Span[] = [];
  for (const day of cycle.days) {
    const phase = day.phase === 'post' ? 'dry' : day.phase;
    const last = spans.at(-1);
    if (last && last.phase === phase) last.to = day.cycleDay;
    else spans.push({ phase, from: day.cycleDay, to: day.cycleDay });
  }
  return spans;
}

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
 * Peak and intercourse use the completed cycles, the Peak Day uses every cycle that has one.
 */
export function gaugesOf(cycles: CycleSummary[], scope: Scope): Gauges {
  const completed = cycles.filter(c => !c.isLatest);
  if (scope === 'all') {
    return {
      length: average(completed.map(c => c.length)),
      afterPeak: average(completed.flatMap(c => (c.afterPeak === null ? [] : [c.afterPeak]))),
      peakDay: average(cycles.flatMap(c => (c.peakDay === null ? [] : [c.peakDay]))),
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

/** The days per stamp and the average mucus score of the cycles in scope. */
export function stampsOf(cycles: CycleSummary[], scope: Scope) {
  const chosen = scope === 'all' ? cycles : cycles.filter(c => c.number === scope);
  const totals = { R: 0, G: 0, W: 0, L: 0 };
  for (const cycle of chosen) {
    for (const key of ['R', 'G', 'W', 'L'] as const) totals[key] += cycle.stamps[key];
  }
  const scores = chosen.flatMap(c => c.days.flatMap(d => (d.obs ? [getMucusScore(d.obs)] : [])));
  return { totals, total: totals.R + totals.G + totals.W + totals.L, mucus: average(scores) };
}

export interface Bar {
  cycleDay: number;
  score: number | null;
  peak: boolean;
  /** The score is written over the Peak Day and over the first day of each fertile run. */
  labelled: boolean;
  cell: ChartCell;
}

/** The mucus score of each day of one cycle. */
export function barsOf(cycle: CycleSummary): Bar[] {
  return cycle.days.map((cell, index) => {
    const score = cell.obs ? getMucusScore(cell.obs) : null;
    const before = cycle.days[index - 1]?.obs;
    const peak = !!cell.obs?.isPeakDay;
    const startsRun = score !== null && score >= 6 && !(before && getMucusScore(before) >= 6);
    return { cycleDay: cell.cycleDay, score, peak, labelled: peak || startsRun, cell };
  });
}
