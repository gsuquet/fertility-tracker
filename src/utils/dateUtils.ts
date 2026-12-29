/**
 * Helper utilities for timezone-safe YYYY-MM-DD date string operations.
 */

/**
 * Returns today's local date in YYYY-MM-DD format.
 */
export const getTodayStr = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** True for a text in the YYYY-MM-DD form. It does not check that the day exists. */
export const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/**
 * Splits a YYYY-MM-DD string into numeric parts. Returns null when a part is missing or not a number.
 */
const parseDateParts = (dateStr: string): [number, number, number] | null => {
  const [year, month, day] = dateStr.split('-').map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    Number.isNaN(year) ||
    Number.isNaN(month) ||
    Number.isNaN(day)
  ) {
    return null;
  }
  return [year, month, day];
};

/**
 * Safely adds or subtracts days from a YYYY-MM-DD date string.
 * Uses pure UTC date math to avoid local timezone offset and DST shifts.
 */
export const addDays = (dateStr: string, days: number): string => {
  const parts = parseDateParts(dateStr);
  if (!parts) {
    return dateStr;
  }
  const [year, month, day] = parts;
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return d.toISOString().slice(0, 10);
};

/**
 * Calculates day difference between two YYYY-MM-DD date strings (endDate - startDate).
 */
export const getDaysDifference = (startDateStr: string, endDateStr: string): number => {
  const startParts = parseDateParts(startDateStr);
  const endParts = parseDateParts(endDateStr);
  if (!startParts || !endParts) {
    return 0;
  }
  const [sYear, sMonth, sDay] = startParts;
  const [eYear, eMonth, eDay] = endParts;
  const start = Date.UTC(sYear, sMonth - 1, sDay);
  const end = Date.UTC(eYear, eMonth - 1, eDay);
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
};
