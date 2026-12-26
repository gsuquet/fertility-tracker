import type { Cycle, Observation } from '../types/crms';
import { addDays } from '../utils/dateUtils';
import { copyableCode } from './observationForm';
import type { CodeFields } from './observationForm';
import { hasObservationCode } from './stampCalculator';

/** The app asks only about these last days: an older day is hard to remember. */
export const RECENT_DAYS = 14;

/**
 * The recent days before today without a code: those of the current cycle, and those with
 * sightings that wait for their code. A day that the person left empty does not come back.
 */
export function missedDays(
  {
    cycle,
    sighted,
    leftEmpty,
  }: { cycle: Cycle | undefined; sighted: string[]; leftEmpty: string[] },
  observations: Observation[],
  today: string
): string[] {
  const coded = new Set(observations.filter(hasObservationCode).map(o => o.date));
  return Array.from({ length: RECENT_DAYS }, (_, i) => addDays(today, i - RECENT_DAYS)).filter(
    date =>
      !coded.has(date) &&
      !leftEmpty.includes(date) &&
      ((cycle && date > cycle.startDate) || sighted.includes(date))
  );
}

/** The fields of a code to pick for another day: the symptoms belong to their own day. */
export type PickedFields = Omit<CodeFields, 'symptoms'>;
export interface UsualCode {
  code: string;
  fields: PickedFields;
}

const PICKS = 6;
const MUCUS_PICKS = 4;

/** Codes to pick for a day: those of the days around it, then the most used, mucus codes first. */
export function usualCodes(observations: Observation[], date: string): UsualCode[] {
  const uses = new Map<string, UsualCode & { times: number }>();
  for (const obs of observations) {
    const { bleeding, stretch, modifiers = [], frequency } = obs;
    const code = copyableCode({ ...obs, symptoms: [] });
    if (!code || obs.date === date) continue;
    const known = uses.get(code);
    const fields = { bleeding, stretch, modifiers, frequency };
    uses.set(code, { code, fields, times: (known?.times ?? 0) + 1 });
  }
  const isMucus = ({ fields }: UsualCode) => Boolean(fields.stretch || fields.modifiers.length);
  const near = [addDays(date, -1), addDays(date, 1)].flatMap(day => {
    const obs = observations.find(o => o.date === day);
    const use = obs && uses.get(copyableCode({ ...obs, symptoms: [] }) ?? '');
    return use ? [use] : [];
  });
  const byUse = [...uses.values()].sort((a, b) => b.times - a.times);
  const ordered = [
    ...near,
    ...byUse.filter(isMucus).slice(0, MUCUS_PICKS),
    ...byUse.filter(use => !isMucus(use)),
  ];
  return [...new Set(ordered)].slice(0, PICKS).map(({ code, fields }) => ({ code, fields }));
}
