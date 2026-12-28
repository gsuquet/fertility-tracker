import type { Day } from '../../domain/cycleDays';
import type { I18n } from './i18n';

/** The name of a phase, with its number in the count of three. */
export const phaseLabel = (i18n: I18n, day: Pick<Day, 'phase' | 'count'>) =>
  day.phase === 'count'
    ? i18n.format(i18n.dict().today.phases.count, { n: day.count as number })
    : i18n.dict().today.phaseNames[day.phase];

/** The phase of a day in a sentence, with its number in the count of three. */
export const phaseText = (i18n: I18n, day: Pick<Day, 'phase' | 'count'>) => {
  const { phases } = i18n.dict().today;
  return day.phase === 'count'
    ? i18n.format(phases.count, { n: day.count as number })
    : phases[day.phase];
};
