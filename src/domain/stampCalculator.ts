import {
  FERTILE_STRETCH_CODES,
  MENSES_BLEEDING_CODES,
  PEAK_TYPE_MODIFIERS,
  PEAK_TYPE_STRETCH_CODES,
  isCodeIn,
} from '../types/crms';
import type {
  BleedingCode,
  FrequencyCode,
  MucusStretch,
  MucusModifier,
  Observation,
  StampType,
} from '../types/crms';

const isClearOrLubricative = (modifiers: MucusModifier[]) =>
  modifiers.some(m => isCodeIn(PEAK_TYPE_MODIFIERS, m));

/**
 * True for Peak-type mucus: clear, stretchy (10) or lubricative. Only this mucus sets the Peak Day.
 */
export const isPeakTypeMucus = (stretch?: MucusStretch, modifiers: MucusModifier[] = []): boolean =>
  isCodeIn(PEAK_TYPE_STRETCH_CODES, stretch) || isClearOrLubricative(modifiers);

/** True for mucus that gets the white stamp: Peak-type, sticky (6) or tacky (8). */
export const isFertileMucus = (stretch?: MucusStretch, modifiers: MucusModifier[] = []): boolean =>
  isCodeIn(FERTILE_STRETCH_CODES, stretch) || isClearOrLubricative(modifiers);

/**
 * Calculates the Creighton Stamp Type for a single day observation.
 */
export function calculateStamp(
  bleeding?: BleedingCode,
  stretch?: MucusStretch,
  modifiers: MucusModifier[] = []
): StampType {
  // 1. Fertile Mucus (White Stamp with Baby)
  if (isFertileMucus(stretch, modifiers)) {
    return 'WHITE_BABY';
  }

  // 2. Bleeding (Red Stamp)
  if (isCodeIn(MENSES_BLEEDING_CODES, bleeding)) {
    return 'RED';
  }
  if (bleeding === 'B' && (!stretch || stretch === '0')) {
    return 'RED';
  }

  // 3. Dry / Non-fertile (Dark Green Stamp)
  return 'DARK_GREEN';
}

/**
 * True when a day has a bleeding, mucus or frequency code. The I mark, the symptoms and the notes
 * alone are not an observation, so such a day shows the empty stamp and no fertility text.
 */
export function hasObservationCode(day: {
  bleeding?: BleedingCode | undefined;
  stretch?: MucusStretch | undefined;
  modifiers?: readonly MucusModifier[] | undefined;
  frequency?: FrequencyCode | undefined;
}): boolean {
  return Boolean(day.bleeding || day.stretch || day.frequency || day.modifiers?.length);
}

/**
 * True when a saved day shows the empty stamp: no code, and the dry fallback stamp. A day of the
 * count of three keeps its stamp, so its fertile mark stays visible.
 */
export function showsEmptyStamp(obs: Observation): boolean {
  return !hasObservationCode(obs) && obs.stamp === 'DARK_GREEN';
}
