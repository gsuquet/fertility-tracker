import { groupObservationsIntoCycles } from '../../../domain/cycleBoundaryDetector';
import { reprocessObservations } from '../../../domain/storedObservations';
import { makeObservation } from '../../../test/factories';
import type { Observation } from '../../../types/crms';
import { dayView } from '../day';

const days = (list: Partial<Observation>[]) =>
  reprocessObservations(list.map(o => makeObservation({ date: '', ...o }) as Observation));

describe('day model', () => {
  it('builds the view of a day', () => {
    const list = days([
      { date: '2026-10-01', bleeding: 'H' },
      { date: '2026-10-02', stretch: '10', modifiers: ['K'] },
      { date: '2026-10-03', stretch: '0' },
    ]);
    const cycles = groupObservationsIntoCycles(list);
    expect(dayView(list, cycles, '2026-10-03')).toMatchObject({
      kind: 'LIGHT_GREEN_BABY_1',
      phase: 'count',
      count: 1,
      cycleDay: 3,
    });
    expect(dayView(list, cycles, '2026-10-05')).toMatchObject({
      kind: 'none',
      count: null,
      cycleDay: 5,
    });
    expect(dayView(list, cycles, '2026-09-30')).toMatchObject({ cycle: null, cycleDay: undefined });
  });
});
