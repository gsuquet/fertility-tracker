import { makeObservation } from '../../test/factories';
import type { BleedingCode, MucusModifier, Observation } from '../../types/crms';
import { bleedingKinds } from '../bleeding';
import { groupObservationsIntoCycles } from '../cycleBoundaryDetector';
import { bleedingQuestion } from '../observationForm';
import { reprocessObservations } from '../storedObservations';

type Entry = '' | '0' | '10' | BleedingCode | [BleedingCode, boolean];

/** One entry for each day from October 1. An empty entry is a day without an observation. */
const days = (...entries: Entry[]): Observation[] =>
  entries.flatMap((entry, index) => {
    if (!entry) return [];
    const date = `2026-10-${String(index + 1).padStart(2, '0')}`;
    if (entry === '0' || entry === '10') return [makeObservation({ date, stretch: entry })];
    if (typeof entry === 'string') return [makeObservation({ date, bleeding: entry })];
    return [makeObservation({ date, bleeding: entry[0], isCycleStart: entry[1] })];
  });
const kinds = (...entries: Entry[]) =>
  groupObservationsIntoCycles(days(...entries))
    .reverse()
    .flatMap(cycle => [...bleedingKinds(cycle.observations).values()]);
const stamps = (...entries: Entry[]) => reprocessObservations(days(...entries)).map(o => o.stamp);

describe('bleedingKinds', () => {
  it('takes the bleeding of a cycle start as the period', () => {
    expect(kinds('H', 'L', 'B', '0', ['VL', true], 'M')).toEqual(Array(5).fill('period'));
  });

  it('takes a bleeding that starts no cycle as unusual, until a cycle starts', () => {
    expect(kinds('H', '0', ['VL', false], 'L', ['M', true], 'M')).toEqual([
      'period',
      'unusual',
      'unusual',
      'period',
      'period',
    ]);
    expect(kinds('H', '0', 'B', 'H')).toEqual(['period', 'unusual', 'period']);
    expect(kinds(['L', false], 'L')).toEqual(['unusual', 'unusual']);
  });

  it('takes only the marked day as unusual inside a period', () => {
    expect(kinds('H', ['H', false], 'L')).toEqual(['period', 'unusualInPeriod', 'period']);
  });

  it('starts another bleeding after more than seven days without a log', () => {
    const gap = (n: number): Entry[] => Array(n).fill('');
    expect(kinds('H', ...gap(6), 'B')).toEqual(['period', 'period']);
    expect(kinds('H', ...gap(7), 'B')).toEqual(['period', 'unusual']);
  });

  it('goes on after a day without a code', () => {
    const [first, last] = days('H', '', 'B') as [Observation, Observation];
    const travel = makeObservation({ date: '2026-10-02', notes: 'Travel' });
    expect([...bleedingKinds([first, travel, last]).values()]).toEqual(['period', 'period']);
  });
});

describe('the count of three after unusual bleeding', () => {
  it('follows the last day of the bleeding', () => {
    expect(stamps('H', '0', ['VL', false], 'VL', '0', '0', '0', '0').slice(4)).toEqual([
      'LIGHT_GREEN_BABY_1',
      'LIGHT_GREEN_BABY_2',
      'LIGHT_GREEN_BABY_3',
      'DARK_GREEN',
    ]);
  });

  it('follows a marked day inside a period, and not the other days of the period', () => {
    expect(stamps('H', ['H', false], '0', '0')[2]).toBe('LIGHT_GREEN_BABY_1');
    expect(stamps('H', 'H', '0', '0')[2]).toBe('DARK_GREEN');
  });

  it('follows brown or red mucus outside a period, also without a bleeding code', () => {
    const last = (modifiers: MucusModifier[], start: Entry) =>
      reprocessObservations([
        ...days(start),
        makeObservation({ date: '2026-10-02', stretch: '2', modifiers }),
        makeObservation({ date: '2026-10-03', stretch: '0' }),
      ]).at(-1)?.stamp;
    expect(last(['B'], '0')).toBe('LIGHT_GREEN_BABY_1');
    expect(last(['R'], '0')).toBe('LIGHT_GREEN_BABY_1');
    expect(last(['C'], '0')).toBe('DARK_GREEN');
    expect(last(['B'], 'H')).toBe('DARK_GREEN');
  });

  it('takes brown mucus on the first day of a chart as unusual', () => {
    const day = makeObservation({ date: '2026-10-01', stretch: '2', modifiers: ['B'] });
    expect([...bleedingKinds([day]).values()]).toEqual(['unusual']);
  });

  it('follows it also after the Peak Day', () => {
    expect(stamps('H', '10', '0', '0', '0', '0', 'B', '0').at(-1)).toBe('LIGHT_GREEN_BABY_1');
  });
});

describe('bleedingQuestion', () => {
  const ask = (list: Observation[], date: string, bleeding?: BleedingCode) =>
    bleedingQuestion({ date, bleeding }, list);

  it('asks for the period on the first day of a bleeding', () => {
    expect(ask(days('0'), '2026-10-02', 'VL')).toBe('period');
    expect(ask([], '2026-10-02', 'B')).toBe('period');
  });

  it('asks if the period started while an unusual bleeding goes on', () => {
    expect(ask(days('H', '0', ['VL', false]), '2026-10-04', 'M')).toBe('started');
  });

  it('offers only the mark inside a period', () => {
    expect(ask(days('H', ['H', false]), '2026-10-03', 'M')).toBe('inPeriod');
  });

  it('does not look at the day itself or at later days', () => {
    expect(ask(days('H', ['H', false], '0', 'B'), '2026-10-02', 'M')).toBe('inPeriod');
  });

  it('asks nothing without bleeding', () => {
    expect(ask(days('H'), '2026-10-02')).toBeNull();
  });
});
