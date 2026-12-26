import type { Sighting } from '../sightings';
import { inOrder, parseDates, parseSightings, suggestCode } from '../sightings';

const see = (...list: Omit<Sighting, 'id' | 'time'>[]): Sighting[] =>
  list.map((sighting, i) => ({ id: i + 1, time: `0${i}:00`, ...sighting }));
const clear = { stretch: '10', modifiers: ['K'] } satisfies Partial<Sighting>;
const dry = { stretch: '0', modifiers: [] } satisfies Partial<Sighting>;

describe('suggestCode', () => {
  it('has no code without a sighting', () => {
    expect(suggestCode([])).toBeNull();
  });

  it('takes the most fertile sign and counts how often it was seen', () => {
    const seen = see(dry, clear, { stretch: '8', modifiers: ['C'] }, clear);
    expect(suggestCode(seen)).toMatchObject({
      code: '10KX2',
      ids: [2, 4],
      kind: 'mucus',
      asksOften: false,
    });
  });

  it.each<[string, Sighting[]]>([
    ['a peak-type sign before a longer stretch', see({ stretch: '10', modifiers: ['C'] }, clear)],
    ['the longer stretch', see({ stretch: '8', modifiers: ['K'] }, clear)],
    ['the first when it is the most fertile', see(clear, dry)],
  ])('prefers %s', (_, seen) => {
    expect(suggestCode(seen)?.code).toBe('10KX1');
  });

  it.each<[string, Sighting[]]>([
    [
      'sticky mucus (6) to shiny, cloudy mucus (4)',
      see({ stretch: '6', modifiers: [] }, { stretch: '4', modifiers: ['C'] }),
    ],
    [
      'sticky mucus (6) to damp, yellow mucus (2)',
      see({ stretch: '6', modifiers: [] }, { stretch: '2', modifiers: ['Y'] }),
    ],
  ])('prefers %s', (_, seen) => {
    expect(suggestCode(seen)?.code).toBe('6X1');
  });

  it('prefers a wet feeling to a dry one', () => {
    expect(suggestCode(see({ stretch: '2', modifiers: [] }, dry))?.code).toBe('2X1');
  });

  it('prefers the last one of two equal signs', () => {
    const seen = see({ modifiers: ['G'] }, { modifiers: ['P'] });
    expect(suggestCode(seen)).toMatchObject({ code: 'PX1', ids: [2] });
  });

  it('lets the person choose how often from three sightings', () => {
    const three = see(clear, clear, clear);
    expect(suggestCode(three)).toMatchObject({ code: '10KX3', asksOften: true });
    expect(suggestCode(three, 'AD')?.code).toBe('10KAD');
    const four = [...three, { ...clear, id: 4, time: '20:00' }];
    expect(suggestCode(four)?.code).toBe('10KAD');
    expect(suggestCode(four, 'X3')?.code).toBe('10KX3');
  });

  it('is dry all day only when every sighting is dry', () => {
    expect(suggestCode(see(dry))).toMatchObject({ code: '0AD', kind: 'dry', asksOften: false });
  });

  it('keeps the heaviest bleeding, with or without mucus', () => {
    const light = { bleeding: 'L', modifiers: [] } satisfies Partial<Sighting>;
    const heavy = { bleeding: 'H', modifiers: [] } satisfies Partial<Sighting>;
    expect(suggestCode(see(light, heavy))).toMatchObject({
      code: 'H',
      ids: [2],
      kind: 'bleeding',
      frequency: undefined,
    });
    expect(suggestCode(see(light, clear))).toMatchObject({ code: 'L 10KX1', ids: [2] });
  });
});

describe('the stored sightings', () => {
  it('puts them in the order of the day', () => {
    const [a, b, c] = see(dry, dry, dry) as [Sighting, Sighting, Sighting];
    const same = { ...a, id: 9 };
    expect(inOrder([c, same, b, a]).map(s => s.id)).toEqual([1, 9, 2, 3]);
  });

  it('reads the valid entries only', () => {
    const valid = { time: '08:10', stretch: '10', modifiers: ['K', 'nope'] };
    const text = JSON.stringify({
      '2026-01-02': {
        seen: [valid, { time: '25:00', stretch: '0' }, { time: '09:00' }, null, 3],
        kept: '10KX1',
      },
      '2026-01-03': { seen: [{ time: '08:10', bleeding: 'H', stretch: 'x' }], kept: 4 },
      '2026-01-04': { seen: [] },
      '2026-01-05': { seen: 'x' },
      soon: { seen: [valid] },
    });
    expect(parseSightings(text)).toEqual({
      '2026-01-02': {
        seen: [{ id: 1, time: '08:10', bleeding: undefined, stretch: '10', modifiers: ['K'] }],
        kept: '10KX1',
      },
      '2026-01-03': {
        seen: [{ id: 1, time: '08:10', bleeding: 'H', stretch: undefined, modifiers: [] }],
        kept: undefined,
      },
    });
  });

  it('reads damaged data as nothing', () => {
    expect(parseSightings(null)).toEqual({});
    expect(parseSightings('{')).toEqual({});
    expect(parseDates('{}')).toEqual([]);
    expect(parseDates('["2026-01-02", "x", 4]')).toEqual(['2026-01-02']);
  });
});
