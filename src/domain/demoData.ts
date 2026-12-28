import type { Observation, ObservationInput } from '../types/crms';
import { calculateStamp } from './stampCalculator';
import { formatCodeString } from './codeParser';
import { addDays } from '../utils/dateUtils';

const CYCLE_DAYS = 28;
const DAYS = 2 * CYCLE_DAYS;

const DRY: ObservationInput = { stretch: '0', frequency: 'AD' };

/** The days of a demo cycle that are not dry. Day 13 is the Peak Day. */
const CYCLE: Record<number, ObservationInput> = {
  1: { bleeding: 'H' },
  2: { bleeding: 'M' },
  3: { bleeding: 'L' },
  4: { bleeding: 'VL' },
  9: { stretch: '2', frequency: 'X2' },
  10: { stretch: '2', frequency: 'X2' },
  11: { stretch: '6', modifiers: ['C/K'], frequency: 'X3', intercourse: true },
  12: { stretch: '8', modifiers: ['K'], frequency: 'X3' },
  13: { stretch: '10', modifiers: ['K', 'L'], frequency: 'AD', symptoms: ['AP'] },
  15: { ...DRY, intercourse: true },
  21: { ...DRY, intercourse: true },
};

/** Two complete 28-day cycles of demo observations. The last day is `todayStr`. */
export function buildDemoObservations(todayStr: string): Observation[] {
  return Array.from({ length: DAYS }, (_, index) => {
    const date = addDays(todayStr, index + 1 - DAYS);
    const cycleDay = (index % CYCLE_DAYS) + 1;
    const day = {
      bleeding: undefined,
      stretch: undefined,
      modifiers: [],
      frequency: undefined,
      symptoms: [],
      intercourse: false,
      ...(CYCLE[cycleDay] ?? DRY),
    };
    return {
      ...day,
      id: `demo_${date}`,
      date,
      cycleDay,
      stamp: calculateStamp(day.bleeding, day.stretch, day.modifiers),
      codeString: formatCodeString(day),
    };
  });
}
