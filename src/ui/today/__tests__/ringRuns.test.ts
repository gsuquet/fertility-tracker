import { groupObservationsIntoCycles } from '../../../domain/cycleBoundaryDetector';
import { firstDays, numberCycles } from '../../../domain/cycleDays';
import { makeObservation } from '../../../test/factories';
import type { NumberedCycle } from '../../../domain/cycleDays';
import { ringRuns } from '../ringRuns';

const cycles = groupObservationsIntoCycles([
  makeObservation({ date: '2026-10-01', bleeding: 'H' }),
  makeObservation({ date: '2026-10-04', bleeding: 'L' }),
  makeObservation({ date: '2026-10-06', stretch: '0' }),
  makeObservation({ date: '2026-10-07', stretch: '10', modifiers: ['K'] }),
  makeObservation({ date: '2026-10-08', stretch: '0' }),
]);
const [cycle] = numberCycles(cycles) as [NumberedCycle];

describe('ringRuns', () => {
  it('keeps the line of a phase over missing days, and leaves a gap between two phases', () => {
    expect(ringRuns(firstDays(cycle, 10))).toEqual([
      { key: 'bleed', from: 1, to: 4 },
      { key: 'dry', from: 6, to: 6 },
      { key: 'fertile', from: 7, to: 7 },
      { key: 'count', from: 8, to: 8 },
    ]);
  });

  it('has no runs without observations', () => {
    expect(
      ringRuns(firstDays({ ...cycle, cycle: { ...cycle.cycle, observations: [] } }, 3))
    ).toEqual([]);
  });
});
