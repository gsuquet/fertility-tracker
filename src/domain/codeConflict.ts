import type { MucusModifier, MucusStretch } from '../types/crms';

/** The code to use for each feel without lubrication, when there was lubrication. */
const WITH_LUBRICATION: Partial<Record<MucusStretch, MucusStretch>> = {
  '2': '10DL',
  '2W': '10WL',
  '4': '10SL',
};

export type CodeConflict =
  | { kind: 'dry'; appearance: string }
  | { kind: 'lubrication'; stretch: MucusStretch; instead: MucusStretch };

/**
 * The parts of a code that contradict each other: dry (0) with an appearance of mucus, or damp, wet
 * or shiny without lubrication (2, 2W, 4) with lubricative (L).
 */
export function codeConflictOf(day: {
  stretch?: MucusStretch | undefined;
  modifiers: readonly MucusModifier[];
}): CodeConflict | null {
  const { stretch, modifiers } = day;
  if (!stretch || !modifiers.length) return null;
  if (stretch === '0') return { kind: 'dry', appearance: modifiers.join(', ') };
  const instead = WITH_LUBRICATION[stretch];
  return instead && modifiers.includes('L') ? { kind: 'lubrication', stretch, instead } : null;
}
