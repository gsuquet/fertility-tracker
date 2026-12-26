import type { Cycle, Observation } from '../../types/crms';
import { addDays } from '../../utils/dateUtils';
import { missedDays, usualCodes } from '../missedDays';
import { toObservation } from '../storedObservations';

const today = '2026-03-20';
const day = (date: string, fields: Partial<Observation>) =>
  toObservation({ ...fields, date, id: date });
const cycle = (startDate: string) => ({ startDate }) as Cycle;

describe('missedDays', () => {
  const none = { cycle: undefined, sighted: [], leftEmpty: [] };

  it('lists the days of the current cycle without a code, before today', () => {
    const observations = [
      day('2026-03-16', { bleeding: 'H' }),
      day('2026-03-18', { stretch: '0' }),
      day('2026-03-19', { notes: 'only a note' }),
    ];
    expect(missedDays({ ...none, cycle: cycle('2026-03-16') }, observations, today)).toEqual([
      '2026-03-17',
      '2026-03-19',
    ]);
  });

  it('looks at the last 14 days and leaves out the days left empty', () => {
    const dates = missedDays(
      { ...none, cycle: cycle('2026-01-01'), leftEmpty: ['2026-03-19'] },
      [],
      today
    );
    expect(dates).toHaveLength(13);
    expect(dates[0]).toBe('2026-03-06');
    expect(dates).not.toContain('2026-03-19');
  });

  it('asks about a day with sightings also without a cycle', () => {
    expect(missedDays({ ...none, sighted: ['2026-03-18', today] }, [], today)).toEqual([
      '2026-03-18',
    ]);
  });
});

describe('usualCodes', () => {
  const codes = (observations: Observation[], date = today) =>
    usualCodes(observations, date).map(use => use.code);

  it('starts with the days around, then the most used mucus codes, then the bleeding', () => {
    const observations = [
      day('2026-02-01', { bleeding: 'H' }),
      day('2026-02-02', { bleeding: 'H' }),
      day('2026-02-03', { bleeding: 'H' }),
      day('2026-02-04', { stretch: '8', modifiers: ['C'], frequency: 'X1' }),
      day('2026-02-05', { modifiers: ['G'], frequency: 'X1' }),
      day('2026-02-06', { modifiers: ['G'], frequency: 'X1' }),
      day('2026-02-07', { notes: 'no code' }),
      day(addDays(today, -1), { stretch: '0', frequency: 'AD', symptoms: ['RAP'] }),
      day(today, { stretch: '10', modifiers: ['K'], frequency: 'X1' }),
    ];
    expect(codes(observations)).toEqual(['0AD', 'GX1', '8CX1', 'H']);
  });

  it('gives at most six codes, and none on an empty chart', () => {
    const observations = (['0', '2', '4', '6', '8'] as const)
      .map((stretch, i) => day(addDays('2026-01-01', i), { stretch }))
      .concat(
        (['H', 'M', 'L'] as const).map((bleeding, i) => day(addDays('2026-01-10', i), { bleeding }))
      );
    expect(codes(observations)).toEqual(['0', '2', '4', '6', 'H', 'M']);
    expect(codes([])).toEqual([]);
    expect(codes([day(addDays(today, 1), { notes: 'no code' })])).toEqual([]);
  });

  it('reads an old day without the list of modifiers', () => {
    const { modifiers: _, ...old } = day('2026-02-01', { stretch: '0' });
    expect(usualCodes([old as Observation], today)[0]?.fields.modifiers).toEqual([]);
  });
});
