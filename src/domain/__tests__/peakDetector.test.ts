import { describe, it, expect } from 'vitest';
import { processCycleObservations } from '../peakDetector';
import { makeObservation } from '../../test/factories';

const cycle = [
  makeObservation({ date: '2026-07-01', bleeding: 'H' }),
  makeObservation({ date: '2026-07-02', stretch: '10', modifiers: ['K'] }),
  makeObservation({ date: '2026-07-03', stretch: '8', modifiers: ['C'] }),
  makeObservation({ date: '2026-07-04', stretch: '0' }),
  makeObservation({ date: '2026-07-05', stretch: '0' }),
  makeObservation({ date: '2026-07-06', stretch: '0' }),
  makeObservation({ date: '2026-07-07', stretch: '0' }),
];

describe('processCycleObservations', () => {
  it('returns an empty list for no observations', () => {
    expect(processCycleObservations([])).toEqual([]);
  });

  it('uses the last peak-type mucus day as the automatic Peak Day', () => {
    const result = processCycleObservations(cycle);
    expect(result.map(o => o.isPeakDay)).toEqual([false, true, false, false, false, false, false]);
    expect(result.map(o => o.stamp)).toEqual([
      'RED',
      'WHITE_BABY',
      'WHITE_BABY',
      'LIGHT_GREEN_BABY_2',
      'LIGHT_GREEN_BABY_3',
      'DARK_GREEN',
      'DARK_GREEN',
    ]);
  });

  it('has no Peak Day when the fertile mucus is only sticky (6) or tacky (8)', () => {
    const result = processCycleObservations([
      makeObservation({ date: '2026-07-01', stretch: '6', modifiers: ['C'] }),
      makeObservation({ date: '2026-07-02', stretch: '8', modifiers: ['C'] }),
      makeObservation({ date: '2026-07-03', stretch: '0' }),
    ]);
    expect(result.map(o => o.isPeakDay)).toEqual([false, false, false]);
    expect(result.map(o => o.stamp)).toEqual(['WHITE_BABY', 'WHITE_BABY', 'DARK_GREEN']);
  });

  it('uses an observation flagged isManualPeak before the automatic Peak Day', () => {
    const flagged = cycle.map(o => (o.date === '2026-07-01' ? { ...o, isManualPeak: true } : o));
    const result = processCycleObservations(flagged);
    expect(result.find(o => o.isPeakDay)?.date).toBe('2026-07-01');
    // A fertile day after the manual peak keeps its white stamp, and Peak-type mucus its count
    expect(result[2]?.stamp).toBe('WHITE_BABY');
    expect(result[3]?.stamp).toBe('LIGHT_GREEN_BABY_2');
  });

  it('has no Peak Day and no post-peak stamps when there is no peak-type mucus', () => {
    const dry = [makeObservation({ date: '2026-07-01', stretch: '0' })];
    const result = processCycleObservations(dry);
    expect(result[0]).toMatchObject({ isPeakDay: false, stamp: 'DARK_GREEN', cycleDay: 1 });
  });

  describe('light green days after fertile mucus', () => {
    const stamps = (observations: Parameters<typeof processCycleObservations>[0]) =>
      processCycleObservations(observations).map(o => o.stamp);

    it('gives three light green days after a mucus patch before the Peak Day', () => {
      expect(
        stamps([
          makeObservation({ date: '2026-07-01', bleeding: 'H' }),
          makeObservation({ date: '2026-07-02', stretch: '10', modifiers: ['K'] }),
          makeObservation({ date: '2026-07-03', stretch: '0' }),
          makeObservation({ date: '2026-07-04', stretch: '0' }),
          makeObservation({ date: '2026-07-05', stretch: '0' }),
          makeObservation({ date: '2026-07-06', stretch: '0' }),
          makeObservation({ date: '2026-07-07', stretch: '10', modifiers: ['L'] }),
          makeObservation({ date: '2026-07-08', stretch: '0' }),
        ])
      ).toEqual([
        'RED',
        'WHITE_BABY',
        'LIGHT_GREEN_BABY_1',
        'LIGHT_GREEN_BABY_2',
        'LIGHT_GREEN_BABY_3',
        'DARK_GREEN',
        'WHITE_BABY',
        'LIGHT_GREEN_BABY_1',
      ]);
    });

    it('restarts the count when mucus comes back during the count', () => {
      expect(
        stamps([
          makeObservation({ date: '2026-07-01', stretch: '10', modifiers: ['K'] }),
          makeObservation({ date: '2026-07-02', stretch: '0' }),
          makeObservation({ date: '2026-07-03', stretch: '10', modifiers: ['K'] }),
          makeObservation({ date: '2026-07-04', stretch: '0' }),
          makeObservation({ date: '2026-07-05', stretch: '0' }),
        ])
      ).toEqual([
        'WHITE_BABY',
        'LIGHT_GREEN_BABY_1',
        'WHITE_BABY',
        'LIGHT_GREEN_BABY_1',
        'LIGHT_GREEN_BABY_2',
      ]);
    });

    it('keeps a red stamp during the count, and counts again from it', () => {
      expect(
        stamps([
          makeObservation({ date: '2026-07-01', stretch: '10', modifiers: ['K'] }),
          makeObservation({ date: '2026-07-02', bleeding: 'B' }),
          makeObservation({ date: '2026-07-03', stretch: '0' }),
        ])
      ).toEqual(['WHITE_BABY', 'RED', 'LIGHT_GREEN_BABY_1']);
    });

    it('counts calendar days when a day is not logged', () => {
      expect(
        stamps([
          makeObservation({ date: '2026-07-01', stretch: '10', modifiers: ['K'] }),
          makeObservation({ date: '2026-07-03', stretch: '0' }),
          makeObservation({ date: '2026-07-05', stretch: '0' }),
        ])
      ).toEqual(['WHITE_BABY', 'LIGHT_GREEN_BABY_2', 'DARK_GREEN']);
    });

    it('starts the count after a manual Peak Day on a dry day', () => {
      expect(
        processCycleObservations([
          makeObservation({ date: '2026-07-01', stretch: '0', isManualPeak: true }),
          makeObservation({ date: '2026-07-02', stretch: '0' }),
        ]).map(o => o.stamp)
      ).toEqual(['DARK_GREEN', 'LIGHT_GREEN_BABY_1']);
    });

    describe('after mucus that is only sticky (6) or tacky (8)', () => {
      /** One code for each day from July 1. An empty code is a day without an observation. */
      const stampsOf = (...codes: ('' | 'B' | '0' | '6' | '8' | '10')[]) =>
        stamps(
          codes.flatMap((code, index) => {
            const date = `2026-07-0${index + 1}`;
            if (!code) return [];
            return [
              makeObservation(code === 'B' ? { date, bleeding: code } : { date, stretch: code }),
            ];
          })
        );

      it('has no count after one or two days', () => {
        expect(stampsOf('6', '0')).toEqual(['WHITE_BABY', 'DARK_GREEN']);
        expect(stampsOf('6', '8', '0')).toEqual(['WHITE_BABY', 'WHITE_BABY', 'DARK_GREEN']);
      });

      it('counts three after three days', () => {
        expect(stampsOf('6', '8', '6', '0', '0', '0', '0').slice(3)).toEqual([
          'LIGHT_GREEN_BABY_1',
          'LIGHT_GREEN_BABY_2',
          'LIGHT_GREEN_BABY_3',
          'DARK_GREEN',
        ]);
      });

      it.each(['0', 'B'] as const)('adds up the days on both sides of a day of %s', code => {
        expect(stampsOf('6', '6', code, '6', '0').at(-1)).toBe('LIGHT_GREEN_BABY_1');
      });

      it('has no count after two days with a dry day between them', () => {
        expect(stampsOf('6', '0', '6', '0').at(-1)).toBe('DARK_GREEN');
      });

      it('counts three after each single day from the third one', () => {
        expect(stampsOf('6', '0', '8', '0', '6', '0', '8', '0')).toEqual([
          'WHITE_BABY',
          'DARK_GREEN',
          'WHITE_BABY',
          'DARK_GREEN',
          'WHITE_BABY',
          'LIGHT_GREEN_BABY_1',
          'WHITE_BABY',
          'LIGHT_GREEN_BABY_1',
        ]);
      });

      it('adds up the days on both sides of Peak-type mucus before the Peak Day', () => {
        expect(stampsOf('6', '6', '10', '6', '0', '10')[4]).toBe('LIGHT_GREEN_BABY_1');
      });

      it('counts a day that is not logged between two days of mucus', () => {
        expect(stampsOf('6', '', '6', '0').at(-1)).toBe('LIGHT_GREEN_BABY_1');
      });

      it('counts a day without a code between two days of mucus', () => {
        expect(
          stamps([
            makeObservation({ date: '2026-07-01', stretch: '6' }),
            makeObservation({ date: '2026-07-02', notes: 'Travel' }),
            makeObservation({ date: '2026-07-03', stretch: '6' }),
            makeObservation({ date: '2026-07-04', stretch: '0' }),
          ]).at(-1)
        ).toBe('LIGHT_GREEN_BABY_1');
      });

      it('keeps the count from a day of Peak-type mucus before the Peak Day', () => {
        expect(stampsOf('10', '6', '0', '0', '0', '10')).toEqual([
          'WHITE_BABY',
          'WHITE_BABY',
          'LIGHT_GREEN_BABY_2',
          'LIGHT_GREEN_BABY_3',
          'DARK_GREEN',
          'WHITE_BABY',
        ]);
      });

      it('keeps the count from the Peak Day, also after three days or more', () => {
        expect(stampsOf('10', '6', '0', '0')).toEqual([
          'WHITE_BABY',
          'WHITE_BABY',
          'LIGHT_GREEN_BABY_2',
          'LIGHT_GREEN_BABY_3',
        ]);
        expect(stampsOf('10', '0', '0', '0', '6', '6', '6', '0').at(-1)).toBe('DARK_GREEN');
      });
    });
  });

  it('sorts the days by date and gives them their cycle days', () => {
    const days = processCycleObservations([
      makeObservation({ date: '2026-07-25', stretch: '0' }),
      makeObservation({ date: '2026-07-20', bleeding: 'H' }),
    ]);
    expect(days.map(d => [d.date, d.cycleDay])).toEqual([
      ['2026-07-20', 1],
      ['2026-07-25', 6],
    ]);
  });
});
