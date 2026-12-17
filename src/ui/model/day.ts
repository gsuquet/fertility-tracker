import { getCycleDayOn } from '../../domain/cycleBoundaryDetector';
import { showsEmptyStamp } from '../../domain/stampCalculator';
import type { Cycle, Observation } from '../../types/crms';
import type { StampKind } from '../components/stamp';
import type { StampKey } from '../state/nav';

export type Phase =
  | 'none'
  | 'nocode'
  | 'bleed'
  | 'peak'
  | 'fertile'
  | 'count'
  | 'yellow'
  | 'post'
  | 'dry';

export interface CycleOn {
  cycle: Cycle;
  /** 1 for the oldest cycle. */
  number: number;
  peakDate: string | undefined;
}

/** The cycle that holds a date, with its number. The cycles come newest first. */
export function cycleOn(cycles: Cycle[], date: string): CycleOn | null {
  const index = cycles.findIndex(c => c.startDate <= date);
  const cycle = cycles[index];
  if (!cycle) return null;
  return {
    cycle,
    number: cycles.length - index,
    peakDate: cycle.observations.find(o => o.isPeakDay)?.date,
  };
}

export const stampKindOf = (obs: Observation | undefined): StampKind =>
  !obs ? 'none' : showsEmptyStamp(obs) ? 'empty' : obs.stamp;

export function phaseOf(obs: Observation | undefined, peakDate: string | undefined): Phase {
  if (!obs) return 'none';
  if (obs.isPeakDay) return 'peak';
  const kind = stampKindOf(obs);
  if (kind === 'empty') return 'nocode';
  if (kind === 'RED') return 'bleed';
  if (kind === 'WHITE_BABY') return 'fertile';
  if (kind === 'YELLOW') return 'yellow';
  if (kind.startsWith('LIGHT_GREEN')) return 'count';
  return peakDate && obs.date > peakDate ? 'post' : 'dry';
}

export interface DayView {
  date: string;
  obs: Observation | undefined;
  kind: StampKind;
  phase: Phase;
  cycle: CycleOn | null;
  cycleDay: number | undefined;
  /** 1, 2 or 3 in the count of three. */
  count: number | null;
}

export function dayView(observations: Observation[], cycles: Cycle[], date: string): DayView {
  const obs = observations.find(o => o.date === date);
  const cycle = cycleOn(cycles, date);
  const kind = stampKindOf(obs);
  return {
    date,
    obs,
    kind,
    phase: phaseOf(obs, cycle?.peakDate),
    cycle,
    cycleDay: getCycleDayOn(cycles, date),
    count: kind.startsWith('LIGHT_GREEN') ? Number(kind.slice(-1)) : null,
  };
}

/** The page of the guide that explains the stamp of a day. */
export const guideKeyOf = (day: Pick<DayView, 'obs' | 'count' | 'kind'>): StampKey => {
  if (day.obs?.isPeakDay) return 'P';
  const keys = { RED: 'R', DARK_GREEN: 'G', WHITE_BABY: 'W', YELLOW: 'Y' } as const;
  if (day.count) return 'L';
  return keys[day.kind as keyof typeof keys] ?? 'E';
};
