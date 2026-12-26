import type { CycleDay, NumberedCycle } from '../domain/cycleDays';
import { firstDays, printedSpan, numberCycles } from '../domain/cycleDays';
import type { Cycle } from '../types/crms';
import { formatDateDisplay } from './dateUtils';

/** The days of one row of the paper chart */
export const PRINT_ROW_DAYS = 35;

/**
 * The cycles that the print and the PNG show, from the oldest to the newest. `cycles` is newest
 * first, as in the app. `ids` holds the selected cycle ids, or 'all'. Without cycles, there is one
 * empty cycle that starts on `today`.
 */
export function selectPrintCycles(cycles: Cycle[], ids: string[], today: string): NumberedCycle[] {
  const all =
    cycles.length > 0 ? cycles : [{ id: 'cycle_empty', startDate: today, observations: [] }];
  const numbered = numberCycles(all);
  const selected =
    ids.includes('all') || ids.length === 0
      ? numbered
      : numbered.filter(({ cycle }) => ids.includes(cycle.id));
  // ISO dates sort as text
  return selected.sort((a, b) => a.cycle.startDate.localeCompare(b.cycle.startDate));
}

/** The cycles without the notes of the days, for a chart that keeps them private */
export const withoutNotes = (cycles: NumberedCycle[]): NumberedCycle[] =>
  cycles.map(numbered => ({
    ...numbered,
    cycle: {
      ...numbered.cycle,
      observations: numbered.cycle.observations.map(obs => ({ ...obs, notes: undefined })),
    },
  }));

/**
 * The days of a cycle, in rows of 35 days. A cycle has at least one row, and as many rows as its
 * span needs. The days after it have only their day and date.
 */
export function printRows(numbered: NumberedCycle): CycleDay[][] {
  const count = Math.max(1, Math.ceil(printedSpan(numbered).length / PRINT_ROW_DAYS));
  const days = firstDays(numbered.cycle, count * PRINT_ROW_DAYS);
  return Array.from({ length: count }, (_, row) =>
    days.slice(row * PRINT_ROW_DAYS, (row + 1) * PRINT_ROW_DAYS)
  );
}

/** The short date of a cycle line, for example "Sep 30" */
export const shortDate = (date: string, locale: string) =>
  formatDateDisplay(date, locale, { month: 'short', day: 'numeric' });

/** The code of a print cell: no spaces, and no AP, RAP or LAP, which the cell shows under it */
export const printCode = (codeString: string) =>
  codeString.replace(/\b(AP|RAP|LAP)\b/g, '').replace(/\s+/g, '');
