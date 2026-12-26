import type { Cycle, Observation, StampType } from '../types/crms';
import { addDays, getDaysDifference } from '../utils/dateUtils';
import { countedBleeding, unusualBleedingDates } from './bleeding';
import { getCycleEndDate } from './cycleBoundaryDetector';
import { hasObservationCode, showsEmptyStamp } from './stampCalculator';

/** The stamp of a day: a stamp type, `empty` for a day without a code, `none` for no observation. */
export type StampKind = StampType | 'empty' | 'none';

export type Phase =
  | 'none'
  | 'nocode'
  | 'bleed'
  | 'unusual'
  | 'peak'
  | 'peakOpen'
  | 'fertile'
  | 'count'
  | 'yellow'
  | 'post'
  | 'dry';

/** What every view shows of a date. */
export interface Day {
  date: string;
  obs: Observation | undefined;
  kind: StampKind;
  phase: Phase;
  /** 1, 2 or 3 in the count of three. */
  count: number | null;
  /** The day of unusual bleeding that this day of the count of three follows. */
  countsFrom: string | null;
}

export interface CycleDay extends Day {
  cycleDay: number;
}

/** A cycle with its place in the chart. */
export interface NumberedCycle {
  cycle: Cycle;
  /** 1 for the oldest cycle. */
  number: number;
  isLatest: boolean;
  /** The first day of the next cycle. The latest cycle has none. */
  nextStart: string | undefined;
  peakDate: string | undefined;
  /** The Peak Day is not confirmed yet: a new fertile day can still move it. */
  peakOpen: boolean;
  /** The dates with bleeding that is not the period. */
  unusual: ReadonlySet<string>;
}

export interface CycleSpan {
  start: string;
  end: string;
  /** The days from the start to the end, both included. */
  length: number;
}

export interface CycleDays extends CycleSpan {
  /** One entry for each date of the span, also for the dates without an observation. */
  days: CycleDay[];
  peak: CycleDay | undefined;
}

/** Days in a row with the same key, from one cycle day to another, both included. */
export interface Run<K> {
  key: K;
  from: number;
  to: number;
}

export const peakOf = (cycle: Cycle) => cycle.observations.find(o => o.isPeakDay);

/** The logged days in a row, without Peak-type mucus, that confirm a Peak Day. */
const CONFIRMING_DAYS = 3;

/**
 * True while the Peak Day that the app found is not confirmed. No day after it has Peak-type
 * mucus, else that day would be the Peak Day, so only the days without a code matter.
 */
export function isPeakOpen(cycle: Cycle): boolean {
  const peak = peakOf(cycle);
  if (!peak || peak.isManualPeak) return false;
  let inARow = 0;
  let last = peak.date;
  for (const obs of cycle.observations) {
    if (obs.date <= peak.date || !hasObservationCode(obs)) continue;
    inARow = obs.date === addDays(last, 1) ? inARow + 1 : 1;
    if (inARow === CONFIRMING_DAYS) return false;
    last = obs.date;
  }
  return true;
}

/** How a stamp shows the Peak Day: `open` while it is not confirmed. */
export type PeakMark = boolean | 'open';

export const peakMark = ({ phase }: Pick<Day, 'phase'>): PeakMark =>
  phase === 'peakOpen' ? 'open' : phase === 'peak';

const stampKindOf = (obs: Observation | undefined): StampKind =>
  !obs ? 'none' : showsEmptyStamp(obs) ? 'empty' : obs.stamp;

function phaseOf(
  obs: Observation | undefined,
  kind: StampKind,
  peakDate: string | undefined,
  peakOpen: boolean,
  isUnusual: boolean
): Phase {
  if (!obs) return 'none';
  if (obs.isPeakDay) return peakOpen ? 'peakOpen' : 'peak';
  if (kind === 'empty') return 'nocode';
  if (kind === 'RED') return isUnusual ? 'unusual' : 'bleed';
  if (kind === 'WHITE_BABY') return 'fertile';
  if (kind === 'YELLOW') return 'yellow';
  if (kind.startsWith('LIGHT_GREEN')) return 'count';
  return !peakOpen && peakDate && obs.date > peakDate ? 'post' : 'dry';
}

export function dayOf(
  date: string,
  obs: Observation | undefined,
  peakDate: string | undefined,
  peakOpen = false,
  unusual?: ReadonlySet<string>
): Day {
  const kind = stampKindOf(obs);
  const count = kind.startsWith('LIGHT_GREEN') ? Number(kind.slice(-1)) : null;
  return {
    date,
    obs,
    kind,
    phase: phaseOf(obs, kind, peakDate, peakOpen, unusual?.has(date) ?? false),
    count,
    countsFrom: countedBleeding(date, count, unusual),
  };
}

const numbered = (cycles: Cycle[], cycle: Cycle, index: number): NumberedCycle => ({
  cycle,
  number: cycles.length - index,
  isLatest: index === 0,
  nextStart: cycles[index - 1]?.startDate,
  peakDate: peakOf(cycle)?.date,
  peakOpen: index === 0 && isPeakOpen(cycle),
  unusual: unusualBleedingDates(cycle.observations),
});

/** The cycles with their numbers. They come newest first, and stay in that order. */
export const numberCycles = (cycles: Cycle[]): NumberedCycle[] =>
  cycles.map((cycle, index) => numbered(cycles, cycle, index));

/** The cycle that holds a date. The cycles come newest first. */
export function cycleOn(cycles: Cycle[], date: string): NumberedCycle | null {
  const index = cycles.findIndex(c => c.startDate <= date);
  const cycle = cycles[index];
  return cycle ? numbered(cycles, cycle, index) : null;
}

export const cycleDayOf = (cycle: Cycle, date: string) =>
  getDaysDifference(cycle.startDate, date) + 1;

const spanUntil = (cycle: Cycle, end: string): CycleSpan => ({
  start: cycle.startDate,
  end,
  length: cycleDayOf(cycle, end),
});

/**
 * The most days without an observation at the end of a completed cycle. After more days, a whole
 * cycle can be missing, so the length of the cycle is not known.
 */
const MAX_UNLOGGED_END = 45;

/** The last day of a completed cycle: the day before the next cycle. */
function completedEnd({ cycle, nextStart }: NumberedCycle): string | undefined {
  if (!nextStart) return undefined;
  const end = addDays(nextStart, -1);
  const lastLogged = getCycleEndDate(cycle);
  return getDaysDifference(lastLogged, end) > MAX_UNLOGGED_END ? lastLogged : end;
}

/** The span of a cycle in the printout: the current cycle ends at its last observation. */
export function printedSpan(numbered: NumberedCycle): CycleSpan {
  const { cycle } = numbered;
  const span = spanUntil(cycle, completedEnd(numbered) ?? getCycleEndDate(cycle));
  return cycle.observations.length ? span : { ...span, length: 0 };
}

/**
 * The span of a cycle on the screen: the current cycle continues until today. When `reach` is a
 * later day of the cycle, the span has it too.
 */
export function shownSpan(numbered: NumberedCycle, today: string, reach?: string): CycleSpan {
  const { cycle, nextStart } = numbered;
  const span = spanUntil(cycle, completedEnd(numbered) ?? today);
  if (!reach || reach <= span.end) return span;
  return spanUntil(cycle, nextStart ? addDays(nextStart, -1) : reach);
}

/** The first `length` days of a cycle. */
export function firstDays(cycle: Cycle, length: number, peakOpen = false): CycleDay[] {
  const byDate = new Map(cycle.observations.map(o => [o.date, o]));
  const peakDate = peakOf(cycle)?.date;
  const unusual = unusualBleedingDates(cycle.observations);
  return Array.from({ length }, (_, index) => {
    const date = addDays(cycle.startDate, index);
    return { ...dayOf(date, byDate.get(date), peakDate, peakOpen, unusual), cycleDay: index + 1 };
  });
}

/** The days of a cycle, as the chart, the ring and the insights show them. */
export function daysOfCycle(cycle: NumberedCycle, today: string, reach?: string): CycleDays {
  const span = shownSpan(cycle, today, reach);
  const days = firstDays(cycle.cycle, span.length, cycle.peakOpen);
  return { ...span, days, peak: days.find(day => peakMark(day)) };
}

/** Joins the runs that follow each other with the same key. */
export function joinRuns<K>(runs: Run<K>[]): Run<K>[] {
  const joined: Run<K>[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last && last.key === run.key) last.to = run.to;
    else joined.push({ ...run });
  }
  return joined;
}

export const runsOf = <K>(days: CycleDay[], keyOf: (day: CycleDay) => K): Run<K>[] =>
  joinRuns(days.map(day => ({ key: keyOf(day), from: day.cycleDay, to: day.cycleDay })));
