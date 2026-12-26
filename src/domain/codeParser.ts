import {
  BLEEDING_CODES,
  FREQUENCY_CODES,
  MODIFIER_CODES,
  STRETCH_CODES,
  SYMPTOM_CODES,
  isCodeIn,
} from '../types/crms';
import type {
  BleedingCode,
  MucusStretch,
  MucusModifier,
  FrequencyCode,
  SymptomCode,
  ObservationInput,
} from '../types/crms';

/** Stretch codes, longest first, so that `10WL` matches before `10`. */
const STRETCH_CODES_LONGEST_FIRST: readonly MucusStretch[] = [...STRETCH_CODES].sort(
  (a, b) => b.length - a.length
);

export interface ParsedCodeResult {
  bleeding?: BleedingCode | undefined;
  stretch?: MucusStretch | undefined;
  modifiers: MucusModifier[];
  frequency?: FrequencyCode | undefined;
  symptoms: SymptomCode[];
  intercourse: boolean;
  /** The parts of the text that are not in the result. */
  unread: string[];
  formattedCode: string;
}

/**
 * Formats structured observation components into a clean, canonical Creighton code string.
 */
export function formatCodeString(obs: ObservationInput): string {
  const parts: string[] = [];

  // 1. Bleeding
  if (obs.bleeding) {
    parts.push(obs.bleeding);
  }

  // 2. Mucus stretch + Modifiers (e.g. 10KL or 2W or 0)
  let mucusToken = '';
  if (obs.stretch) {
    mucusToken = obs.stretch;
    if (obs.modifiers && obs.modifiers.length > 0) {
      mucusToken += obs.modifiers.join('');
    }
  } else if (obs.modifiers && obs.modifiers.length > 0) {
    mucusToken = obs.modifiers.join('');
  }

  // 3. Frequency (e.g. X1, X2, X3, AD) - concatenated directly to mucus token if present
  if (obs.frequency) {
    if (mucusToken) {
      mucusToken += obs.frequency;
    } else {
      parts.push(obs.frequency);
    }
  }

  if (mucusToken) {
    // A lone appearance code that is also a bleeding code (B, L) gets a dash,
    // so that the parser does not read it as bleeding.
    parts.push(isCodeIn(BLEEDING_CODES, mucusToken) ? `-${mucusToken}` : mucusToken);
  }

  // 4. Intercourse marker ('I')
  if (obs.intercourse) {
    parts.push('I');
  }

  // 5. Symptoms (AP, RAP, LAP), each as its own token
  if (obs.symptoms) {
    parts.push(...obs.symptoms);
  }

  return parts.join(' ').trim();
}

/**
 * Appends each symptom code that a stored code string does not show yet.
 * Code strings saved before symptoms were formatted lack them.
 */
export function appendMissingSymptoms(codeString: string, symptoms: SymptomCode[]): string {
  const tokens = codeString.trim().toUpperCase().split(/\s+/);
  const missing = symptoms.filter(sym => !tokens.includes(sym));
  return [codeString.trim(), ...missing].join(' ');
}

/**
 * A bleeding code written against the mucus code. L and B are appearance codes too, so they are
 * bleeding only before a stretch code.
 */
const LEADING_BLEEDING = /^(?:(VL|H|M)(?=.)|(L|B)(?=\d))/;

/** Characters that people write between codes. The dash also marks a lone appearance code. */
const SEPARATORS = /[-/.,]/;

/**
 * Softly parses and auto-formats user-entered Creighton code strings.
 */
export function parseCodeString(input: string): ParsedCodeResult {
  const normalized = input.trim().toUpperCase();
  const tokens = normalized.split(/\s+/).filter(Boolean);

  let bleeding: BleedingCode | undefined;
  let stretch: MucusStretch | undefined;
  const modifiers: MucusModifier[] = [];
  let frequency: FrequencyCode | undefined;
  const symptoms: SymptomCode[] = [];
  let intercourse = false;
  const unread: string[] = [];
  const readFrequency = (next: FrequencyCode) => {
    if (frequency && frequency !== next) unread.push(frequency);
    frequency = next;
  };

  for (const [index, word] of tokens.entries()) {
    // No other code ends with I
    if (word.endsWith('I')) intercourse = true;
    let token = word.replace(/I$/, '');
    if (!token) continue;

    if (isCodeIn(FREQUENCY_CODES, token)) {
      readFrequency(token);
      continue;
    }

    if (isCodeIn(SYMPTOM_CODES, token)) {
      if (!symptoms.includes(token)) {
        symptoms.push(token);
      }
      continue;
    }

    // B is brown bleeding only as the first token. Elsewhere it is the brown appearance code.
    // L is lubricative when the mucus code before it can still continue, as in "10 K L AD".
    const mucusContinues = !frequency && (modifiers.length > 0 || (stretch && stretch !== '0'));
    if (
      !bleeding &&
      isCodeIn(BLEEDING_CODES, token) &&
      (token !== 'B' || index === 0) &&
      (token !== 'L' || !mucusContinues)
    ) {
      bleeding = token;
      continue;
    }
    const leading = LEADING_BLEEDING.exec(token)?.[0];
    if (!bleeding && isCodeIn(BLEEDING_CODES, leading)) {
      bleeding = leading;
      token = token.slice(leading.length);
    }

    let remaining = token;

    // Check if token ends with a valid frequency code (e.g. 10KLX3 -> frequency X3, remaining 10KL)
    const matchedFreq = FREQUENCY_CODES.find(f => remaining.endsWith(f));
    if (matchedFreq) {
      readFrequency(matchedFreq);
      remaining = remaining.slice(0, remaining.length - matchedFreq.length);
    }

    // Check stretch prefix
    const matchedStretch = STRETCH_CODES_LONGEST_FIRST.find(s => remaining.startsWith(s));

    if (matchedStretch) {
      if (stretch) unread.push(stretch);
      stretch = matchedStretch;
      remaining = remaining.slice(matchedStretch.length);
    }

    // Parse remaining modifiers
    let modIdx = 0;
    let skipped = '';
    while (modIdx < remaining.length) {
      const doubleMod = remaining.slice(modIdx, modIdx + 3); // Check C/K
      if (doubleMod === 'C/K') {
        if (!modifiers.includes('C/K')) modifiers.push('C/K');
        modIdx += 3;
        continue;
      }

      const singleMod = remaining.slice(modIdx, modIdx + 1);
      if (isCodeIn(MODIFIER_CODES, singleMod)) {
        if (!modifiers.includes(singleMod)) modifiers.push(singleMod);
      } else if (!SEPARATORS.test(singleMod)) {
        skipped += singleMod;
      }
      modIdx += 1;
    }
    if (skipped) unread.push(skipped);
  }

  const formattedCode = formatCodeString({
    bleeding,
    stretch,
    modifiers,
    frequency,
    symptoms,
    intercourse,
  });

  return {
    bleeding,
    stretch,
    modifiers,
    frequency,
    symptoms,
    intercourse,
    unread,
    formattedCode,
  };
}
