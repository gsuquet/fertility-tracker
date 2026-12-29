import {
  BLEEDING_CODES,
  FREQUENCY_CODES,
  MODIFIER_CODES,
  STRETCH_CODES,
  SYMPTOM_CODES,
  isCodeIn,
} from '../types/crms';
import type { Observation, MucusModifier, SymptomCode } from '../types/crms';
import { isIsoDate } from '../utils/dateUtils';
import { isRecord } from './json';
import { calculateStamp } from './stampCalculator';
import { formatCodeString } from './codeParser';

/**
 * Validates and sanitizes a single raw object into a conforming Observation record. The code text
 * comes from the fields, not from the stored text.
 * Returns null if the object is corrupted beyond recovery (e.g. missing or invalid date).
 */
export function validateObservation(raw: unknown): Observation | null {
  if (!isRecord(raw)) return null;
  // Date is mandatory and must match YYYY-MM-DD
  const { date } = raw;
  if (!isIsoDate(date)) return null;

  // Validate or fallback optional biomarker fields
  const bleeding = isCodeIn(BLEEDING_CODES, raw.bleeding) ? raw.bleeding : undefined;

  const stretch = isCodeIn(STRETCH_CODES, raw.stretch) ? raw.stretch : undefined;

  const modifiers: MucusModifier[] = Array.isArray(raw.modifiers)
    ? raw.modifiers.filter((m: unknown) => isCodeIn(MODIFIER_CODES, m))
    : [];

  const frequency = isCodeIn(FREQUENCY_CODES, raw.frequency) ? raw.frequency : undefined;

  const symptoms: SymptomCode[] = Array.isArray(raw.symptoms)
    ? [...new Set(raw.symptoms.filter((s: unknown) => isCodeIn(SYMPTOM_CODES, s)))]
    : [];

  const intercourse: boolean = Boolean(raw.intercourse);
  const notes: string = typeof raw.notes === 'string' ? raw.notes : '';
  const isManualPeak: boolean = Boolean(raw.isManualPeak);
  const isCycleStart: boolean | undefined =
    typeof raw.isCycleStart === 'boolean' ? raw.isCycleStart : undefined;

  const cycleDay: number = typeof raw.cycleDay === 'number' && raw.cycleDay > 0 ? raw.cycleDay : 1;

  const id: string =
    typeof raw.id === 'string' && raw.id.trim().length > 0 ? raw.id : `obs_${date}_${Date.now()}`;

  const stamp = calculateStamp(bleeding, stretch, modifiers);
  return {
    id,
    date,
    cycleDay,
    bleeding,
    stretch,
    modifiers,
    frequency,
    symptoms,
    intercourse,
    notes,
    isManualPeak,
    isCycleStart,
    stamp,
    codeString: formatCodeString({
      bleeding,
      stretch,
      modifiers,
      frequency,
      symptoms,
      intercourse,
    }),
  };
}
