import { groupObservationsIntoCycles } from '../../../domain/cycleBoundaryDetector';
import { reprocessObservations } from '../../../domain/storedObservations';
import { makeObservation } from '../../../test/factories';
import type { Observation } from '../../../types/crms';
import { cycleOn, dayView, phaseOf, stampKindOf } from '../day';

const days = (list: Partial<Observation>[]) =>
  reprocessObservations(list.map(o => makeObservation({ date: '', ...o }) as Observation));

describe('day model', () => {
  it('finds the cycle of a date, with its number', () => {
    const list = days([
      { date: '2026-10-01', bleeding: 'H', stamp: 'RED' },
      { date: '2026-10-29', bleeding: 'H', stamp: 'RED' },
    ]);
    const cycles = groupObservationsIntoCycles(list);
    expect(cycleOn(cycles, '2026-09-30')).toBeNull();
    expect(cycleOn(cycles, '2026-10-05')?.number).toBe(1);
    expect(cycleOn(cycles, '2026-11-02')?.number).toBe(cycles.length);
  });

  it('gives the stamp and the phase of each day', () => {
    expect(stampKindOf(undefined)).toBe('none');
    expect(stampKindOf(makeObservation({ date: 'x', stamp: 'DARK_GREEN' }))).toBe('empty');
    const base = { date: '2026-10-10', cycleDay: 1 };
    expect(phaseOf(undefined, undefined)).toBe('none');
    expect(
      phaseOf(makeObservation({ ...base, isPeakDay: true, stamp: 'WHITE_BABY' }), undefined)
    ).toBe('peak');
    expect(phaseOf(makeObservation({ ...base, stamp: 'DARK_GREEN' }), undefined)).toBe('nocode');
    expect(phaseOf(makeObservation({ ...base, bleeding: 'H', stamp: 'RED' }), undefined)).toBe(
      'bleed'
    );
    expect(
      phaseOf(makeObservation({ ...base, stretch: '10', stamp: 'WHITE_BABY' }), undefined)
    ).toBe('fertile');
    expect(phaseOf(makeObservation({ ...base, stretch: '0', stamp: 'YELLOW' }), undefined)).toBe(
      'yellow'
    );
    expect(
      phaseOf(makeObservation({ ...base, stretch: '0', stamp: 'LIGHT_GREEN_BABY_1' }), undefined)
    ).toBe('count');
    const dry = makeObservation({ ...base, stretch: '0', stamp: 'DARK_GREEN' });
    expect(phaseOf(dry, '2026-10-01')).toBe('post');
    expect(phaseOf(dry, '2026-10-20')).toBe('dry');
    expect(phaseOf(dry, undefined)).toBe('dry');
  });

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
    expect(dayView(list, cycles, '2026-10-05')).toMatchObject({ kind: 'none', count: null });
  });
});
