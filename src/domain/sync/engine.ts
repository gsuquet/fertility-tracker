/**
 * One sync with a vault store. The engine has no network code and no storage code:
 * the vault store reads and writes the content, and the application saves the result.
 */
import type { Observation, ObservationInput } from '../../types/crms';
import { isUserObservation } from '../backupReminder';
import { receiveClock, zeroClock } from './clock';
import type { Clock } from './clock';
import { dayKey, toSyncDay } from './canonical';
import { cycleOfDates } from './cycles';
import { firstSyncDays } from './localChanges';
import { mergeDays } from './merge';
import type { SyncConflict } from './merge';
import { sameVaultDays, toObservationInputs } from './vaultContent';
import type { VaultDay } from './vaultContent';

/** More deleted days than this need the confirmation of the user. */
export const MAX_DELETIONS_WITHOUT_CONFIRMATION = 7;

/** The reads and writes of one sync after a changed vault (`412`). */
export const MAX_SYNC_ATTEMPTS = 5;

export interface SyncState {
  member: string;
  /** The last clock that the device gave or received. */
  clock: Clock;
  /** The days of the last comparison with the observations. */
  local: VaultDay[];
  /** The vault days of the last merge. Null before the first merge. */
  base: VaultDay[] | null;
  /** The ETag of the vault that has the days of the base, when the device knows it. */
  etag?: string;
}

/** The days of a vault and its ETag. */
export interface KnownVault {
  days: VaultDay[];
  etag: string;
}

export interface VaultStore {
  /**
   * The vault days and their ETag, or null when the vault has no content. With `known`, the
   * store can give `known` again when the vault still has that ETag.
   */
  read(known?: KnownVault | null): Promise<KnownVault | null>;
  /** The new ETag, or null when the vault changed after the read (`412`). */
  write(days: VaultDay[], etag: string | null): Promise<string | null>;
}

export interface SyncInput {
  /** The state with the local changes, from `stampLocalChanges()`. */
  state: SyncState;
  store: VaultStore;
  confirmDeletions: (dates: string[]) => Promise<boolean>;
}

export type SyncResult =
  | { status: 'cancelled' | 'busy'; state: SyncState }
  | {
      status: 'synced';
      state: SyncState;
      observations: ObservationInput[];
      conflicts: SyncConflict[];
      /** The dates where the merge changes the day or the manual Peak Day on the device. */
      changedDates: string[];
      /** The dates of the device that lost their manual Peak Day to another one of their cycle. */
      displacedPeaks: string[];
    };

export type SyncedResult = Extract<SyncResult, { status: 'synced' }>;

/** The state of a device that joins a vault: its days get the zero clock, so the vault wins. */
export function newSyncState(member: string, observations: Observation[]): SyncState {
  return {
    member,
    clock: zeroClock(member),
    local: firstSyncDays(observations, member),
    base: null,
  };
}

/**
 * Merges the local days with the vault and writes the result. The application saves the
 * observations of a `synced` result first, then the new state.
 */
export async function syncOnce(input: SyncInput): Promise<SyncResult> {
  const { state, store } = input;
  // Without a local change, the base and its ETag let the store skip the download of an
  // unchanged vault. A local change needs the vault for the write.
  const { base, etag: baseEtag } = state;
  let known =
    base !== null && baseEtag !== undefined && sameVaultDays(state.local, base)
      ? { days: base, etag: baseEtag }
      : null;

  for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt++) {
    const remote = await store.read(known);
    // After a changed vault (`412`), the next read gets the vault again
    known = null;
    const remoteDays = remote?.days ?? [];
    const merged = mergeDays(state.local, state.base, remoteDays);
    if (
      merged.deletedDates.length > MAX_DELETIONS_WITHOUT_CONFIRMATION &&
      !(await input.confirmDeletions(merged.deletedDates))
    ) {
      return { status: 'cancelled', state };
    }
    let etag = remote?.etag;
    if (!sameVaultDays(merged.days, remoteDays)) {
      const written = await store.write(merged.days, remote?.etag ?? null);
      if (written === null) continue;
      etag = written;
    }
    const clock = receiveClock(
      state.clock,
      merged.days.flatMap(entry => [entry.clock, entry.peak?.clock])
    );
    return {
      status: 'synced',
      state: {
        member: state.member,
        clock,
        local: merged.days,
        base: merged.days,
        ...(etag === undefined ? {} : { etag }),
      },
      observations: toObservationInputs(merged.days),
      conflicts: merged.conflicts,
      changedDates: merged.changedDates,
      displacedPeaks: merged.displacedPeaks,
    };
  }
  return { status: 'busy', state };
}

/** The canonical text of each user day, with its manual Peak Day. */
const keyOfDates = (observations: Observation[]): Map<string, string> =>
  new Map(
    observations
      .filter(isUserObservation)
      .map(o => [o.date, `${dayKey(toSyncDay(o))}|${o.isManualPeak === true}`])
  );

/** True when two lists have the same user days and manual Peak Days. */
export function sameUserDays(a: Observation[], b: Observation[]): boolean {
  const [first, second] = [keyOfDates(a), keyOfDates(b)];
  return first.size === second.size && [...first].every(([date, key]) => second.get(date) === key);
}

/** Gives a manual Peak Day back to each of the dates whose cycle has none now, the later date first. */
function giveBackPeaks(observations: ObservationInput[], dates: string[]): void {
  const live = observations.map(o => ({ date: o.date as string, day: toSyncDay(o) }));
  const cycleOf = cycleOfDates(live);
  const cycleOfDay = (o: ObservationInput) => cycleOf.get(o.date as string);
  const taken = new Set(observations.filter(o => o.isManualPeak).map(cycleOfDay));
  for (const [index, o] of [...observations.entries()].reverse()) {
    if (!dates.includes(o.date as string) || taken.has(cycleOfDay(o))) continue;
    observations[index] = { ...o, isManualPeak: true };
    taken.add(cycleOfDay(o));
  }
}

/**
 * Keeps the changes that the user made while the engine waited for the vault store. `sent` is the
 * list that the sync received, and `current` is the list now. Each date that changed between the
 * two keeps its current version. When the merge also changed that date, the merged version goes
 * to the conflicts. A manual Peak Day that lost to another one of its cycle comes back when the
 * changes took the other one away or split the cycle. The application then saves the observations and the state of the result.
 */
export function keepEditsDuringSync(
  result: SyncedResult,
  sent: Observation[],
  current: Observation[]
): { observations: ObservationInput[]; conflicts: SyncConflict[] } {
  const before = keyOfDates(sent);
  const now = keyOfDates(current);
  const edited = new Set(
    [...new Set([...before.keys(), ...now.keys()])].filter(
      date => before.get(date) !== now.get(date)
    )
  );
  const mergedOf = new Map(result.state.local.map(entry => [entry.date, entry]));
  const conflicts = [...result.conflicts];
  for (const date of result.changedDates.filter(date => edited.has(date))) {
    const merged = mergedOf.get(date) as VaultDay;
    conflicts.push({ date, day: merged.day, clock: merged.clock });
  }
  const observations: ObservationInput[] = [
    ...result.observations.filter(o => !edited.has(o.date as string)),
    ...current.filter(o => isUserObservation(o) && edited.has(o.date)),
  ].sort((a, b) => (a.date as string).localeCompare(b.date as string));
  giveBackPeaks(
    observations,
    result.displacedPeaks.filter(date => !edited.has(date))
  );
  return { observations, conflicts };
}
