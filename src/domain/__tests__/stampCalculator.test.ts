import { describe, it, expect } from 'vitest';
import {
  calculateStamp,
  hasObservationCode,
  isFertileMucus,
  isPeakTypeMucus,
  lacksMucusRecord,
  needsStretch,
  showsEmptyStamp,
} from '../stampCalculator';
import { BLEEDING_CODES } from '../../types/crms';
import { makeObservation } from '../../test/factories';

describe('isPeakTypeMucus', () => {
  it('returns false when there is no stretch and no modifier', () => {
    expect(isPeakTypeMucus()).toBe(false);
  });

  it.each(['10', '10DL', '10SL', '10WL'] as const)('returns true for stretch %s', s => {
    expect(isPeakTypeMucus(s)).toBe(true);
  });

  it.each(['0', '2', '2W', '4', '6', '8'] as const)(
    'returns false for stretch %s without clear or lubricative mucus',
    s => {
      expect(isPeakTypeMucus(s, ['C', 'P', 'Y'])).toBe(false);
    }
  );

  it.each(['K', 'L', 'C/K'] as const)('returns true for sticky mucus with %s', modifier => {
    expect(isPeakTypeMucus('6', [modifier])).toBe(true);
  });
});

describe('isFertileMucus', () => {
  it('returns false when there is no stretch and no modifier', () => {
    expect(isFertileMucus()).toBe(false);
  });

  it.each(['6', '8', '10', '10DL', '10SL', '10WL'] as const)('returns true for stretch %s', s => {
    expect(isFertileMucus(s)).toBe(true);
    expect(calculateStamp(undefined, s)).toBe('WHITE_BABY');
  });

  it.each(['0', '2', '2W', '4'] as const)('returns false for stretch %s without K or L', s => {
    expect(isFertileMucus(s, ['C', 'P', 'Y'])).toBe(false);
  });
});

describe('calculateStamp', () => {
  it.each(['H', 'M', 'L', 'VL'] as const)('returns RED for %s without mucus', bleeding => {
    expect(calculateStamp(bleeding)).toBe('RED');
  });

  it.each(['0', '2', '2W', '4'] as const)('returns DARK_GREEN for stretch %s', s => {
    expect(calculateStamp(undefined, s)).toBe('DARK_GREEN');
    expect(calculateStamp(undefined, s, ['K'])).toBe('WHITE_BABY');
    expect(calculateStamp(undefined, s, ['L'])).toBe('WHITE_BABY');
    expect(calculateStamp(undefined, s, ['C/K'])).toBe('WHITE_BABY');
  });

  it('returns RED for brown bleeding with no mucus', () => {
    expect(calculateStamp('B')).toBe('RED');
  });

  it('returns RED for brown bleeding with a dry 0 observation', () => {
    expect(calculateStamp('B', '0')).toBe('RED');
  });

  it.each(['2', '2W', '4'] as const)('returns RED for each bleeding code with stretch %s', s => {
    for (const bleeding of BLEEDING_CODES) expect(calculateStamp(bleeding, s)).toBe('RED');
  });

  it.each(['B', 'R'] as const)('returns RED for mucus with blood (%s), unless it is fertile', m => {
    expect(calculateStamp(undefined, '2', [m])).toBe('RED');
    expect(calculateStamp(undefined, '6', [m])).toBe('WHITE_BABY');
  });

  it('returns WHITE_BABY when peak-type mucus occurs during bleeding', () => {
    expect(calculateStamp('L', '10', ['K'])).toBe('WHITE_BABY');
  });

  it('returns DARK_GREEN when there is no observation', () => {
    expect(calculateStamp()).toBe('DARK_GREEN');
  });
});

describe('needsStretch', () => {
  it('is true for an appearance without a stretch only', () => {
    expect(needsStretch({ modifiers: ['C'] })).toBe(true);
    expect(needsStretch({ stretch: '6', modifiers: ['C'] })).toBe(false);
    expect(needsStretch({ modifiers: [] })).toBe(false);
    expect(needsStretch({})).toBe(false);
  });
});

describe('lacksMucusRecord', () => {
  it('is true for light flow without a word on the mucus', () => {
    expect(lacksMucusRecord({ bleeding: 'L' })).toBe(true);
    expect(lacksMucusRecord({ bleeding: 'VL', modifiers: [] })).toBe(true);
    expect(lacksMucusRecord({ bleeding: 'VL', stretch: '0' })).toBe(false);
    expect(lacksMucusRecord({ bleeding: 'L', modifiers: ['C'] })).toBe(false);
    expect(lacksMucusRecord({ bleeding: 'H' })).toBe(false);
    expect(lacksMucusRecord({})).toBe(false);
  });
});

describe('hasObservationCode', () => {
  it('is false with no bleeding, mucus or frequency code, also with I, symptoms or notes', () => {
    expect(hasObservationCode({})).toBe(false);
    expect(hasObservationCode({ modifiers: [] })).toBe(false);
  });

  it.each([
    [{ bleeding: 'H' }],
    [{ stretch: '0' }],
    [{ modifiers: ['K'] }],
    [{ frequency: 'AD' }],
  ] as const)('is true for %o', fields => {
    expect(hasObservationCode(fields)).toBe(true);
  });
});

describe('showsEmptyStamp', () => {
  it('is true for a saved day with no code and the dry fallback stamp', () => {
    expect(showsEmptyStamp(makeObservation({ date: '2026-09-15', intercourse: true }))).toBe(true);
  });

  it('keeps a day of the count of three with no code, so its fertile mark stays', () => {
    const countDay = makeObservation({ date: '2026-09-15', stamp: 'LIGHT_GREEN_BABY_1' });
    expect(showsEmptyStamp(countDay)).toBe(false);
  });

  it('is false for a day with a code', () => {
    expect(showsEmptyStamp(makeObservation({ date: '2026-09-15', stretch: '0' }))).toBe(false);
  });
});
