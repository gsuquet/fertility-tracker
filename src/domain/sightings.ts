import { BLEEDING_CODES, MODIFIER_CODES, STRETCH_CODES, isCodeIn } from '../types/crms';
import type { BleedingCode, FrequencyCode, MucusModifier, MucusStretch } from '../types/crms';
import { formatCodeString } from './codeParser';
import { getMucusScore } from './mucusScore';
import { hasObservationCode, isPeakTypeMucus } from './stampCalculator';

/** What was seen at one moment of a day. The code of the day comes from all of them. */
export interface Sighting {
  id: number;
  /** HH:MM, in the time of the device. */
  time: string;
  bleeding?: BleedingCode | undefined;
  stretch?: MucusStretch | undefined;
  modifiers: MucusModifier[];
}

export interface DaySightings {
  seen: Sighting[];
  /** The last suggested code that the person answered, with a save or with **Keep**. */
  kept?: string | undefined;
}

export type SightingsByDate = Record<string, DaySightings>;

/** How often the sign of the day was seen, when three sightings or more have it. */
export type OftenChoice = Extract<FrequencyCode, 'X3' | 'AD'>;

export interface Suggestion {
  bleeding: BleedingCode | undefined;
  stretch: MucusStretch | undefined;
  modifiers: MucusModifier[];
  frequency: FrequencyCode | undefined;
  code: string;
  /** The sightings that the code comes from. */
  ids: number[];
  kind: 'mucus' | 'dry' | 'bleeding';
  /** The person can choose between "3 times" and "all day". */
  asksOften: boolean;
}

/** From this number of sightings with the same sign, the person chooses between X3 and AD. */
const OFTEN = 3;

const signOf = ({ stretch, modifiers }: Pick<Sighting, 'stretch' | 'modifiers'>) =>
  formatCodeString({ stretch, modifiers });
/** The code of one sighting. It has no frequency: the day has it. */
export const sightingCode = ({ bleeding, stretch, modifiers }: Omit<Sighting, 'id' | 'time'>) =>
  formatCodeString({ bleeding, stretch, modifiers });

const isDry = (sighting: Sighting) => signOf(sighting) === '0';

/** What makes one mucus sign more fertile than another, the strongest reason first. */
const fertility = (sighting: Sighting): number[] => [
  Number(isPeakTypeMucus(sighting.stretch, sighting.modifiers)),
  getMucusScore(sighting),
  Number.parseInt(sighting.stretch ?? '0', 10),
  Number(!isDry(sighting)),
];

const isMoreFertile = (a: Sighting, b: Sighting): boolean => {
  const [left, right] = [fertility(a), fertility(b)];
  const index = left.findIndex((value, i) => value !== right[i]);
  return index >= 0 && (left[index] as number) > (right[index] as number);
};

const frequencyOf = (count: number, often: OftenChoice | null): FrequencyCode => {
  if (count === 1) return 'X1';
  if (count === 2) return 'X2';
  return often ?? (count > OFTEN ? 'AD' : 'X3');
};

/**
 * The code of a day from its sightings, in the order of the day: the heaviest bleeding, with the
 * most fertile mucus sign and how often it was seen. Between two equal signs, the last one wins.
 * The person decides: nothing saves this code by itself.
 */
export function suggestCode(
  sightings: readonly Sighting[],
  often: OftenChoice | null = null
): Suggestion | null {
  if (sightings.length === 0) return null;
  const bleeding = BLEEDING_CODES.find(code => sightings.some(s => s.bleeding === code));
  const withMucus = sightings.filter(s => signOf(s) !== '');
  const [first] = withMucus;
  if (!first) {
    return {
      bleeding,
      stretch: undefined,
      modifiers: [],
      frequency: undefined,
      code: formatCodeString({ bleeding }),
      ids: sightings.filter(s => s.bleeding === bleeding).map(s => s.id),
      kind: 'bleeding',
      asksOften: false,
    };
  }
  const top = withMucus.reduce((best, s) => (isMoreFertile(best, s) ? best : s), first);
  const same = withMucus.filter(s => signOf(s) === signOf(top));
  const dry = isDry(top);
  const { stretch, modifiers } = top;
  const frequency = dry ? 'AD' : frequencyOf(same.length, often);
  return {
    bleeding,
    stretch,
    modifiers,
    frequency,
    code: formatCodeString({ bleeding, stretch, modifiers, frequency }),
    ids: same.map(s => s.id),
    kind: dry ? 'dry' : 'mucus',
    asksOften: !dry && same.length >= OFTEN,
  };
}

/** The sightings in the order of the day. */
export const inOrder = (sightings: readonly Sighting[]): Sighting[] =>
  [...sightings].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const objectOf = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const readSighting = (value: unknown, index: number): Sighting | null => {
  const { time, bleeding, stretch, modifiers } = objectOf(value);
  const sighting: Sighting = {
    id: index + 1,
    time: String(time),
    bleeding: isCodeIn(BLEEDING_CODES, bleeding) ? bleeding : undefined,
    stretch: isCodeIn(STRETCH_CODES, stretch) ? stretch : undefined,
    modifiers: Array.isArray(modifiers) ? modifiers.filter(m => isCodeIn(MODIFIER_CODES, m)) : [],
  };
  return TIME.test(sighting.time) && hasObservationCode(sighting) ? sighting : null;
};

const parseJson = (text: string | null): unknown => {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
};

/** Reads the stored sightings. An entry that is not valid is left out. */
export function parseSightings(text: string | null): SightingsByDate {
  const days: SightingsByDate = {};
  for (const [date, value] of Object.entries(objectOf(parseJson(text)))) {
    const { seen, kept } = objectOf(value);
    if (!DATE.test(date) || !Array.isArray(seen)) continue;
    const list = seen.map(readSighting).filter(s => s !== null);
    if (list.length === 0) continue;
    days[date] = { seen: list, kept: typeof kept === 'string' ? kept : undefined };
  }
  return days;
}

/** Reads the stored dates that the person left empty. */
export function parseDates(text: string | null): string[] {
  const value = parseJson(text);
  return Array.isArray(value) ? value.filter(d => typeof d === 'string' && DATE.test(d)) : [];
}
