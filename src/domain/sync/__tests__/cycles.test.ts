import { describe, expect, it } from 'vitest';
import { groupObservationsIntoCycles } from '../../cycleBoundaryDetector';
import { makeObservation } from '../../../test/factories';
import { toSyncDay } from '../canonical';
import { cycleOfDates } from '../cycles';

describe('cycleOfDates', () => {
  it('gives the cycle ids of groupObservationsIntoCycles()', () => {
    const observations = [
      makeObservation({ date: '2026-10-01', bleeding: 'H' }),
      makeObservation({ date: '2026-10-02', bleeding: 'M' }),
      makeObservation({ date: '2026-10-03', stretch: '0' }),
      makeObservation({ date: '2026-10-10', bleeding: 'B' }),
      makeObservation({ date: '2026-10-11', bleeding: 'L' }),
      makeObservation({ date: '2026-10-12', stretch: '6', isCycleStart: true }),
      makeObservation({ date: '2026-10-20', stretch: '0' }),
      makeObservation({ date: '2026-10-21', bleeding: 'H', isCycleStart: false }),
      makeObservation({ date: '2026-10-29', bleeding: 'VL' }),
    ];
    const expected = new Map(
      groupObservationsIntoCycles(observations).flatMap(cycle =>
        cycle.observations.map(o => [o.date, cycle.id] as const)
      )
    );
    const days = observations.map(o => ({ date: o.date, day: toSyncDay(o) })).reverse();
    expect(cycleOfDates(days)).toEqual(expected);
    expect(new Set(expected.values()).size).toBe(4);
  });

  it('gives an empty map without days', () => {
    expect(cycleOfDates([])).toEqual(new Map());
  });
});
