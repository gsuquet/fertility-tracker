import type { CycleDay, Run } from '../../domain/cycleDays';
import { joinRuns, runsOf } from '../../domain/cycleDays';
import { stampLook } from '../components/stamp';

export type RingPhase = 'bleed' | 'dry' | 'fertile' | 'count' | 'yellow';

const PHASES: Partial<Record<ReturnType<typeof stampLook>['key'], RingPhase>> = {
  red: 'bleed',
  green: 'dry',
  white: 'fertile',
  lightGreen: 'count',
  yellow: 'yellow',
};

/**
 * The named phases around the ring. Days without a stamp between two days of one phase keep the
 * line of the phase.
 */
export function ringRuns(days: CycleDay[]): Run<RingPhase>[] {
  const runs = runsOf(days, day => PHASES[stampLook(day.kind).key]);
  const filled = runs.map((run, i) => {
    const before = runs[i - 1]?.key;
    return !run.key && before === runs[i + 1]?.key ? { ...run, key: before } : run;
  });
  return joinRuns(filled).filter((run): run is Run<RingPhase> => run.key !== undefined);
}
