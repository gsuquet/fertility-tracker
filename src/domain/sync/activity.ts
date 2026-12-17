/** What the sync did, for the activity list of the devices page. */
export const ACTIVITY_KINDS = [
  'synced',
  'received',
  'conflict',
  'error',
  'read',
  'joined',
  'invited',
  'removed',
  'left',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface ActivityEntry {
  /** The time in milliseconds. */
  at: number;
  kind: ActivityKind;
  /** The number of days or conflicts. */
  n?: number;
  /** The reason of an error, or the name of a device. */
  reason?: string;
}

export const ACTIVITY_KEEP = 30;

const isEntry = (value: unknown): value is ActivityEntry => {
  const e = value as Partial<ActivityEntry> | null;
  return (
    typeof e?.at === 'number' &&
    ACTIVITY_KINDS.includes(e.kind as ActivityKind) &&
    (e.n === undefined || typeof e.n === 'number') &&
    (e.reason === undefined || typeof e.reason === 'string')
  );
};

export function parseActivity(text: string | null): ActivityEntry[] {
  try {
    const value: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(value) ? value.filter(isEntry) : [];
  } catch {
    return [];
  }
}

const same = (a: ActivityEntry, b: ActivityEntry) =>
  (a.kind === 'synced' || a.kind === 'error') && a.kind === b.kind && a.reason === b.reason;

/**
 * Adds an entry, newest first. A sync that changed nothing, or the same error again, only moves
 * the time of the entry before it: the page syncs each time it shows.
 */
export function addActivity(list: ActivityEntry[], entry: ActivityEntry): ActivityEntry[] {
  const [last, ...rest] = list;
  if (last && same(last, entry)) return [entry, ...rest];
  return [entry, ...list].slice(0, ACTIVITY_KEEP);
}
