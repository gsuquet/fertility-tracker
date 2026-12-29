import type { CycleDay } from './cycleDays';
import { hasObservationCode } from './stampCalculator';
import type { MucusModifier, MucusStretch, Observation } from '../types/crms';

type MucusFields = Pick<Observation, 'stretch' | 'modifiers'>;

/** Points for the stretch: 4 from 2.5 cm (1 inch), 2 for less, 0 for no stretch. */
const STRETCH_POINTS: Partial<Record<MucusStretch, number>> = { '6': 2, '8': 2, '10': 4 };

const CLEAR: readonly MucusModifier[] = ['K', 'C/K'];
const OTHER_COLORS: readonly MucusModifier[] = ['B', 'C', 'R', 'Y'];
const LUBRICATIVE_STRETCHES: readonly (MucusStretch | undefined)[] = ['10DL', '10SL', '10WL'];

/**
 * The mucus score of one day, from 0 to 16: up to 4 points each for the stretch, the color, the
 * sensation and the change. The scale is the one of Hilgers, with the points that the study
 * PMC8487651 gives. The study does not say what the change compares with, so it is read here as the
 * change from dry: 4 points to lubricative, 2 points to other mucus.
 */
export function getMucusScore({ stretch, modifiers = [] }: MucusFields): number {
  const has = (list: readonly MucusModifier[]) => modifiers.some(m => list.includes(m));
  const color = has(CLEAR) ? 4 : has(OTHER_COLORS) ? 2 : 0;
  const lubricative = LUBRICATIVE_STRETCHES.includes(stretch) || modifiers.includes('L');
  const sensation = lubricative ? 4 : 0;
  const isMucus = modifiers.length > 0 || (stretch !== undefined && stretch !== '0');
  const change = lubricative ? 4 : isMucus ? 2 : 0;
  return ((stretch && STRETCH_POINTS[stretch]) ?? 0) + color + sensation + change;
}

/** The days of the mucus cycle score: the Peak Day and the five days before it. */
const SCORE_DAYS = 6;

/** The mucus cycle score, or the reason why a cycle has none. */
export type CycleScore =
  | { status: 'noPeak' }
  | { status: 'open' }
  | { status: 'missing'; logged: number }
  | { status: 'ready'; value: number; points: number[]; sum: number };

/**
 * The average mucus score of the Peak Day and the five days before it, from 0 to 16. It waits for a
 * confirmed Peak Day and needs a code on each of the six days: a missing day is never a dry day.
 */
export function cycleScoreOf({
  days,
  peakDay,
  peakOpen,
}: {
  days: CycleDay[];
  peakDay: number | null;
  peakOpen: boolean;
}): CycleScore {
  if (peakDay === null) return { status: 'noPeak' };
  if (peakOpen) return { status: 'open' };
  const points = days
    .slice(Math.max(0, peakDay - SCORE_DAYS), peakDay)
    .flatMap(({ obs }) => (obs && hasObservationCode(obs) ? [getMucusScore(obs)] : []));
  if (points.length < SCORE_DAYS) return { status: 'missing', logged: points.length };
  const sum = points.reduce((a, b) => a + b, 0);
  return { status: 'ready', value: Math.round((sum / SCORE_DAYS) * 10) / 10, points, sum };
}
