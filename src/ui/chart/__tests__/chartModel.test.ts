import { groupObservationsIntoCycles } from '../../../domain/cycleBoundaryDetector';
import { reprocessObservations } from '../../../domain/storedObservations';
import type { Observation } from '../../../types/crms';
import { buildChart, columnLabel, scrollToShow } from '../chartModel';

const day = (date: string, fields: Partial<Observation>): Observation => ({
  id: date,
  date,
  cycleDay: 1,
  modifiers: [],
  symptoms: [],
  intercourse: false,
  notes: '',
  isManualPeak: false,
  stamp: 'DARK_GREEN',
  codeString: '',
  ...fields,
});

const cycles = groupObservationsIntoCycles(
  reprocessObservations([
    day('2026-10-01', { bleeding: 'H' }),
    day('2026-10-04', { stretch: '10', modifiers: ['K'] }),
    day('2026-10-05', { stretch: '0' }),
    day('2026-10-10', { bleeding: 'H' }),
    day('2026-10-16', { stretch: '10', modifiers: ['K'] }),
    day('2026-10-17', { stretch: '0' }),
  ])
);

describe('buildChart', () => {
  it('puts the newest cycle first, by cycle day', () => {
    const chart = buildChart(cycles, '2026-10-20', 'day');
    expect(chart.peakColumn).toBeNull();
    expect(chart.columns).toBe(11);
    const [now, first] = chart.rows;
    expect(now).toMatchObject({ number: 2, isLatest: true, length: 11, missing: 7 });
    expect(first).toMatchObject({ number: 1, end: '2026-10-09', length: 9, missing: 6 });
    expect(first?.cells[3]).toMatchObject({ date: '2026-10-04', phase: 'peak', cycleDay: 4 });
    expect(first?.cells[4]).toMatchObject({ phase: 'count', count: 1 });
    expect(first?.cells[1]).toMatchObject({ kind: 'none', phase: 'none' });
    expect(first?.cells[8]).toMatchObject({ date: '2026-10-09', phase: 'none' });
    expect(first?.cells[9]).toEqual({ blank: 9 });
  });

  it('lines the rows up on the Peak Day', () => {
    const chart = buildChart(cycles, '2026-10-20', 'peak');
    expect(chart.peakColumn).toBe(6);
    expect(chart.rows[0]?.cells[6]).toMatchObject({ date: '2026-10-16' });
    expect(chart.rows[1]?.cells[6]).toMatchObject({ date: '2026-10-04' });
    expect(chart.rows[1]?.cells[2]).toEqual({ blank: 2 });
  });

  it('keeps day 1 when no cycle has a Peak Day', () => {
    const plain = groupObservationsIntoCycles([day('2026-10-01', { bleeding: 'H', stamp: 'RED' })]);
    expect(buildChart(plain, '2026-10-02', 'peak').peakColumn).toBeNull();
    expect(buildChart([], '2026-10-02', 'day')).toEqual({ peakColumn: null, columns: 0, rows: [] });
  });
});

describe('columnLabel', () => {
  it('counts from day 1, or around the Peak Day', () => {
    expect(columnLabel(0, null)).toBe('1');
    expect(columnLabel(4, 4)).toBe('P');
    expect(columnLabel(1, 4)).toBe('−3');
    expect(columnLabel(6, 4)).toBe('+2');
  });
});

describe('scrollToShow', () => {
  it('puts the day near the right edge, with the days before it', () => {
    expect(scrollToShow(500, 300)).toBe(216);
    expect(scrollToShow(100, 300)).toBe(0);
  });
});
