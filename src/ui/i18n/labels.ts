import type { Phase } from '../model/day';
import type { I18n } from './i18n';

/** The name of a phase, with its number in the count of three. */
export const phaseLabel = (i18n: I18n, day: { phase: Phase; count: number | null }) =>
  day.phase === 'count'
    ? i18n.format(i18n.dict().today.phases.count, { n: day.count as number })
    : i18n.dict().today.phaseNames[day.phase];
