import { makeObservation } from '../../test/factories';
import type { Observation } from '../../types/crms';
import { groupObservationsIntoCycles } from '../cycleBoundaryDetector';
import type { NumberedCycle } from '../cycleDays';
import {
  cycleOn,
  dayOf,
  daysOfCycle,
  firstDays,
  isPeakOpen,
  numberCycles,
  peakMark,
  printedSpan,
  runsOf,
} from '../cycleDays';

const date = '2026-10-10';
const phase = (fields: Partial<Observation>, peakDate?: string) =>
  dayOf(date, makeObservation({ date, ...fields }), {
    peakDate,
    peakOpen: false,
    unusual: new Set(),
  }).phase;

const cycles = groupObservationsIntoCycles([
  makeObservation({ date: '2026-10-01', bleeding: 'H' }),
  makeObservation({ date: '2026-10-04', stretch: '10', modifiers: ['K'] }),
  makeObservation({ date: '2026-10-05', stretch: '0' }),
  makeObservation({ date: '2026-10-10', bleeding: 'H' }),
  makeObservation({ date: '2026-10-12', stretch: '0' }),
]);
const [current, completed] = numberCycles(cycles) as [NumberedCycle, NumberedCycle];
const empty = { id: 'e', startDate: '2026-10-01', observations: [] };

describe('dayOf', () => {
  it('gives the stamp of a day, with no observation or no code', () => {
    expect(dayOf(date, undefined, null)).toEqual({
      date,
      obs: undefined,
      kind: 'none',
      phase: 'none',
      count: null,
      countsFrom: null,
    });
    const noCode = makeObservation({ date, stamp: 'DARK_GREEN' });
    expect(dayOf(date, noCode, null)).toMatchObject({ kind: 'empty', phase: 'nocode' });
  });

  it('gives the phase of each stamp', () => {
    expect(phase({ isPeakDay: true, stamp: 'WHITE_BABY' })).toBe('peak');
    expect(phase({ bleeding: 'H', stamp: 'RED' })).toBe('bleed');
    expect(phase({ stretch: '10', stamp: 'WHITE_BABY' })).toBe('fertile');
    expect(phase({ stretch: '0', stamp: 'YELLOW' })).toBe('yellow');
  });

  it('gives the number in the count of three', () => {
    const second = makeObservation({ date, stretch: '0', stamp: 'LIGHT_GREEN_BABY_2' });
    expect(dayOf(date, second, null)).toMatchObject({ phase: 'count', count: 2 });
  });

  it('tells a dry day after the Peak Day from one before it', () => {
    const dry = { stretch: '0', stamp: 'DARK_GREEN' } as const;
    expect(phase(dry, '2026-10-01')).toBe('post');
    expect(phase(dry, '2026-10-20')).toBe('dry');
    expect(phase(dry)).toBe('dry');
  });
});

describe('numberCycles and cycleOn', () => {
  it('counts from the oldest cycle and marks the latest', () => {
    expect(current).toMatchObject({ number: 2, isLatest: true, peakDate: undefined });
    expect(completed).toMatchObject({ number: 1, isLatest: false, peakDate: '2026-10-04' });
  });

  it('finds the cycle of a date', () => {
    expect(cycleOn(cycles, '2026-09-30')).toBeNull();
    expect(cycleOn(cycles, '2026-10-07')).toEqual(completed);
    expect(cycleOn(cycles, '2026-11-02')).toEqual(current);
  });
});

describe('daysOfCycle', () => {
  it('continues the current cycle until today', () => {
    const { days, ...span } = daysOfCycle(current, '2026-10-15');
    expect(span).toEqual({ start: '2026-10-10', end: '2026-10-15', length: 6, peak: undefined });
    expect(days.map(d => [d.date, d.cycleDay, d.phase])).toEqual([
      ['2026-10-10', 1, 'bleed'],
      ['2026-10-11', 2, 'none'],
      ['2026-10-12', 3, 'dry'],
      ['2026-10-13', 4, 'none'],
      ['2026-10-14', 5, 'none'],
      ['2026-10-15', 6, 'none'],
    ]);
  });

  it('ends a completed cycle the day before the next one, with its Peak Day', () => {
    const { days, ...rest } = daysOfCycle(completed, '2026-10-15');
    expect(rest).toMatchObject({ end: '2026-10-09', length: 9, peak: { cycleDay: 4 } });
    expect(days).toHaveLength(9);
    expect(days.at(-1)?.phase).toBe('none');
  });

  it('continues the current cycle until a later day that it must reach', () => {
    expect(daysOfCycle(current, '2026-10-15', '2026-10-16')).toMatchObject({ length: 7 });
    expect(daysOfCycle(current, '2026-10-15', '2026-10-12')).toMatchObject({ length: 6 });
  });

  it('ends at the last observation when a whole cycle can be missing after it', () => {
    const cycleBefore = (next: string) =>
      numberCycles(
        groupObservationsIntoCycles([
          makeObservation({ date: '2026-01-01', bleeding: 'H' }),
          makeObservation({ date: '2026-01-10', stretch: '0' }),
          makeObservation({ date: next, bleeding: 'H' }),
        ])
      )[1] as NumberedCycle;
    // 45 days without an observation, then 46
    expect(daysOfCycle(cycleBefore('2026-02-25'), '2026-03-01').length).toBe(55);
    expect(daysOfCycle(cycleBefore('2026-02-26'), '2026-03-01').length).toBe(10);
    expect(daysOfCycle(cycleBefore('2026-02-26'), '2026-03-01', '2026-01-20').length).toBe(56);
  });
});

describe('printedSpan and firstDays', () => {
  it('ends the current cycle at its last observation, and a completed one before the next', () => {
    expect(printedSpan(current)).toEqual({
      start: '2026-10-10',
      end: '2026-10-12',
      length: 3,
    });
    expect(printedSpan(completed)).toMatchObject({ end: '2026-10-09', length: 9 });
  });

  it('has no days in an empty cycle', () => {
    const [numbered] = numberCycles([empty]) as [NumberedCycle];
    expect(printedSpan(numbered)).toEqual({ start: '2026-10-01', end: '2026-10-01', length: 0 });
  });

  it('gives days after the last observation', () => {
    const [numbered] = numberCycles([empty]) as [NumberedCycle];
    expect(firstDays(numbered, 2).map(d => [d.cycleDay, d.date, d.kind])).toEqual([
      [1, '2026-10-01', 'none'],
      [2, '2026-10-02', 'none'],
    ]);
  });
});

describe('runsOf', () => {
  it('joins the days in a row with the same key', () => {
    expect(runsOf(firstDays(completed, 5), day => day.phase)).toEqual([
      { key: 'bleed', from: 1, to: 1 },
      { key: 'none', from: 2, to: 3 },
      { key: 'peak', from: 4, to: 4 },
      { key: 'count', from: 5, to: 5 },
    ]);
  });
});

describe('isPeakOpen', () => {
  const dry = { stretch: '0' } as const;
  const cycle = (after: number[], fields: Partial<Observation> = dry, manual = false) => {
    const days = groupObservationsIntoCycles([
      makeObservation({ date: '2026-10-01', bleeding: 'H' }),
      makeObservation({ date: '2026-10-10', stretch: '10', isManualPeak: manual }),
      ...after.map(n => makeObservation({ date: `2026-10-${10 + n}`, ...fields })),
    ]);
    return (numberCycles(days) as [NumberedCycle])[0];
  };

  it('stays open until three days in a row have a code', () => {
    expect(isPeakOpen(cycle([]).cycle)).toBe(true);
    expect(isPeakOpen(cycle([1, 2]).cycle)).toBe(true);
    expect(isPeakOpen(cycle([1, 2, 3]).cycle)).toBe(false);
  });

  it('starts the three days again after a day without a code', () => {
    expect(isPeakOpen(cycle([1, 2, 4, 5]).cycle)).toBe(true);
    expect(isPeakOpen(cycle([1, 2, 4, 5, 6]).cycle)).toBe(false);
    expect(isPeakOpen(cycle([1, 2, 3], { notes: 'only' }).cycle)).toBe(true);
  });

  it('is never open for a Peak Day set by the person, or without one', () => {
    expect(isPeakOpen(cycle([], dry, true).cycle)).toBe(false);
    expect(isPeakOpen(empty)).toBe(false);
  });

  it('gives open days no After Peak, and closes with the next cycle', () => {
    const open = cycle([4]);
    expect(open.peakOpen).toBe(true);
    const { days, peak } = daysOfCycle(open, '2026-10-14');
    expect(peak).toMatchObject({ cycleDay: 10, phase: 'peakOpen' });
    expect(days.at(-1)?.phase).toBe('dry');
    expect(completed.peakOpen).toBe(false);
    expect(daysOfCycle(completed, '2026-10-15').peak?.phase).toBe('peak');
  });
});

describe('peakMark', () => {
  it('tells an open Peak Day from a confirmed one', () => {
    expect(['peakOpen', 'peak', 'dry'].map(p => peakMark({ phase: p as 'dry' }))).toEqual([
      'open',
      true,
      false,
    ]);
  });
});
