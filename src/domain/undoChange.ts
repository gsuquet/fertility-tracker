import type { Observation } from '../types/crms';
import { isUserObservation } from './backupReminder';
import { groupObservationsIntoCycles } from './cycleBoundaryDetector';
import { sameDay, toSyncDay } from './sync/canonical';

const byDate = (list: Observation[]) => new Map(list.map(o => [o.date, o]));
const peakDates = (list: Observation[]) =>
  new Set(list.filter(o => o.isManualPeak).map(o => o.date));
/** The dates of `peaks` in each cycle of the list. */
const peaksByCycle = (list: Observation[], peaks: Set<string>): string[][] =>
  groupObservationsIntoCycles(list).map(cycle =>
    cycle.observations.map(o => o.date).filter(date => peaks.has(date))
  );

const contentOf = (day: Observation | undefined) => (day ? toSyncDay(day) : null);

/**
 * The days without a change that made `after` from `before`. A day that is different from `after`
 * changed later, for example in a sync, and stays as it is now. The manual Peak Day of each date
 * has its own comparison, as in the sync.
 */
export function undoChange(
  before: Observation[],
  after: Observation[],
  current: Observation[]
): Observation[] {
  const hasDemo = (list: Observation[]) => !list.every(isUserObservation);
  // A sync removed the demo days: the undo must not bring them back, nor take their dates for edits
  if (hasDemo(after) && !hasDemo(current)) {
    return undoChange(before.filter(isUserObservation), after.filter(isUserObservation), current);
  }
  const old = byDate(before);
  const then = byDate(after);
  const now = byDate(current);
  const oldPeaks = peakDates(before);
  const thenPeaks = peakDates(after);
  const nowPeaks = peakDates(current);
  const gained = new Set([...nowPeaks].filter(date => !thenPeaks.has(date)));

  const changedLater = ({ date }: Observation) =>
    !sameDay(contentOf(then.get(date)), contentOf(now.get(date))) ||
    // The new day of the change has a later Peak Day: the Peak Day needs its day
    (gained.has(date) && !old.has(date));
  const days = [...before.filter(o => !changedLater(o)), ...current.filter(changedLater)].sort(
    (a, b) => a.date.localeCompare(b.date)
  );

  // The sync keeps one manual Peak Day in each cycle. A Peak Day that lost to another one can come
  // back, because the undo can move or split them. Without another one, a device removed it.
  const lost = new Set([...thenPeaks].filter(date => !nowPeaks.has(date)));
  const removed = new Set(
    peaksByCycle(current, new Set([...lost, ...nowPeaks]))
      .filter(dates => !dates.some(date => nowPeaks.has(date)))
      .flat()
  );
  const peaks = new Set([...[...oldPeaks].filter(date => !removed.has(date)), ...gained]);

  // Peak Days that shared a cycle before the change, and that nothing changed since, stay together.
  // Else a later one wins, then a current one, then the last date, as in the sync.
  const known = peaksByCycle(before, oldPeaks);
  const changedPeak = (date: string) => gained.has(date) || lost.has(date);
  for (const shared of peaksByCycle(days, peaks)) {
    const together = known.some(dates => shared.every(date => dates.includes(date)));
    if (shared.length < 2 || (together && !shared.some(changedPeak))) continue;
    const winners = [gained, nowPeaks]
      .map(set => shared.filter(date => set.has(date)))
      .concat([shared.slice(-1)])
      .find(dates => dates.length > 0) as string[];
    for (const date of shared) if (!winners.includes(date)) peaks.delete(date);
  }
  return days.map(o => ({ ...o, isManualPeak: peaks.has(o.date) }));
}
