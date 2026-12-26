import { describe, expect, it } from 'vitest';
import { makeObservation } from '../../test/factories';
import type { NumberedCycle } from '../../domain/cycleDays';
import { numberCycles } from '../../domain/cycleDays';
import type { Cycle } from '../../types/crms';
import { printCode, printRows, selectPrintCycles, shortDate } from '../printCycles';

const cycle = (id: string, startDate: string, days = 1): Cycle => ({
  id,
  startDate,
  observations: Array.from({ length: days }, (_, i) =>
    makeObservation({
      date: `${startDate.slice(0, 8)}${String(Number(startDate.slice(8)) + i).padStart(2, '0')}`,
      cycleDay: i + 1,
    })
  ),
});

const only = (one: Cycle) => (numberCycles([one]) as [NumberedCycle])[0];

// Newest first, as in the app
const cycles = [cycle('c3', '2026-09-21'), cycle('c2', '2026-09-11'), cycle('c1', '2026-09-01')];

describe('selectPrintCycles', () => {
  it('numbers the cycles from the oldest and sorts them from the oldest', () => {
    expect(
      selectPrintCycles(cycles, ['all'], '2026-10-01').map(c => [c.cycle.id, c.number])
    ).toEqual([
      ['c1', 1],
      ['c2', 2],
      ['c3', 3],
    ]);
  });

  it('keeps all the cycles for an empty selection', () => {
    expect(selectPrintCycles(cycles, [], '2026-10-01')).toHaveLength(3);
  });

  it('keeps only the selected cycles, with their numbers', () => {
    expect(selectPrintCycles(cycles, ['c3', 'c1'], '2026-10-01').map(c => c.number)).toEqual([
      1, 3,
    ]);
  });

  it('gives one empty cycle that starts today when there are no cycles', () => {
    expect(selectPrintCycles([], ['all'], '2026-10-01')).toEqual([
      {
        cycle: { id: 'cycle_empty', startDate: '2026-10-01', observations: [] },
        number: 1,
        isLatest: true,
        peakDate: undefined,
        peakOpen: false,
        unusual: new Set(),
      },
    ]);
  });
});

describe('printRows', () => {
  it('gives one row of 35 days, with the dates of the empty days', () => {
    const rows = printRows(only(cycle('c', '2026-09-01', 2)));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveLength(35);
    expect(rows[0]?.[1]?.obs?.cycleDay).toBe(2);
    expect(rows[0]?.[34]).toMatchObject({ cycleDay: 35, obs: undefined, date: '2026-10-05' });
  });

  it('adds a row for a cycle longer than 35 days', () => {
    const long: Cycle = {
      id: 'c',
      startDate: '2026-09-01',
      observations: [makeObservation({ date: '2026-10-06', cycleDay: 36 })],
    };
    const rows = printRows(only(long));
    expect(rows.map(r => r.length)).toEqual([35, 35]);
    expect(rows[1]?.[0]?.obs?.cycleDay).toBe(36);
  });

  it('starts an empty cycle on its start date', () => {
    const rows = printRows(only({ id: 'e', startDate: '2026-10-01', observations: [] }));
    expect(rows[0]?.[0]).toMatchObject({ cycleDay: 1, obs: undefined, date: '2026-10-01' });
  });
});

describe('printCode', () => {
  it('removes the spaces and the AP, RAP and LAP marks', () => {
    expect(printCode('10KL AD AP')).toBe('10KLAD');
    expect(printCode('6C X1 RAP LAP')).toBe('6CX1');
  });
});

describe('shortDate', () => {
  it('writes the short date in the language', () => {
    expect(shortDate('2026-09-30', 'en-US')).toBe('Sep 30');
    expect(shortDate('2026-09-30', 'fr-FR')).toBe('30 sept.');
  });
});
