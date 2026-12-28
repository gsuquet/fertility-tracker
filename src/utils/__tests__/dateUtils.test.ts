import { describe, it, expect } from 'vitest';
import { getTodayStr, addDays, getDaysDifference } from '../dateUtils';

describe('dateUtils', () => {
  describe('getTodayStr', () => {
    it('returns a string in YYYY-MM-DD format', () => {
      const today = getTodayStr();
      expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe('addDays', () => {
    it.each([
      ['a day forward', '2026-07-29', 1, '2026-07-30'],
      ['a day back', '2026-07-29', -1, '2026-07-28'],
      ['into the next month', '2026-07-31', 1, '2026-08-01'],
      ['into the month before', '2026-08-01', -1, '2026-07-31'],
      ['into the next year', '2026-12-31', 1, '2027-01-01'],
      ['into the year before', '2027-01-01', -1, '2026-12-31'],
      ['onto a leap day', '2028-02-28', 1, '2028-02-29'],
      ['past a leap day', '2028-02-29', 1, '2028-03-01'],
    ])('goes %s', (_, from, days, to) => {
      expect(addDays(from, days)).toBe(to);
    });

    it('handles invalid date strings gracefully', () => {
      expect(addDays('invalid-date', 1)).toBe('invalid-date');
    });
  });

  describe('getDaysDifference', () => {
    it('returns 0 for same dates', () => {
      expect(getDaysDifference('2026-07-20', '2026-07-20')).toBe(0);
    });

    it('returns correct day difference spanning days and months', () => {
      expect(getDaysDifference('2026-07-20', '2026-07-25')).toBe(5);
      expect(getDaysDifference('2026-07-25', '2026-08-05')).toBe(11);
    });

    it('handles reverse dates with negative values', () => {
      expect(getDaysDifference('2026-07-25', '2026-07-20')).toBe(-5);
    });
  });

  describe('invalid input', () => {
    it('returns 0 from getDaysDifference when a date is not valid', () => {
      expect(getDaysDifference('2026-07-01', 'xx')).toBe(0);
      expect(getDaysDifference('xx', '2026-07-01')).toBe(0);
    });
  });
});
