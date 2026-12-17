import type { StampType } from '../../types/crms';
import type { Dictionary } from '../i18n/i18n';
import { formatMessage } from '../../i18n/format';

/** The stamp of a day: a stamp type, `empty` for a day without a code, `none` for no observation. */
export type StampKind = StampType | 'empty' | 'none';

export interface StampLook {
  key: 'red' | 'green' | 'white' | 'lightGreen' | 'yellow' | 'empty' | 'none';
  count: number | null;
  baby: boolean;
  drop: boolean;
}

export function stampLook(kind: StampKind): StampLook {
  const count = kind.startsWith('LIGHT_GREEN_BABY_') ? Number(kind.slice(-1)) : null;
  if (count) return { key: 'lightGreen', count, baby: true, drop: false };
  const keys = {
    RED: 'red',
    DARK_GREEN: 'green',
    WHITE_BABY: 'white',
    YELLOW: 'yellow',
    empty: 'empty',
    none: 'none',
  } as const;
  const key = keys[kind as keyof typeof keys];
  return { key, count: null, baby: key === 'white', drop: key === 'red' };
}

/** The words of a stamp for a screen reader. */
export function stampName(
  dict: Dictionary,
  kind: StampKind,
  marks: { peak?: boolean | undefined; intercourse?: boolean | undefined } = {}
): string {
  const look = stampLook(kind);
  let name = look.count
    ? formatMessage(dict.stamps.lightGreenDay, { n: look.count })
    : dict.stamps[look.key];
  if (marks.peak) name = formatMessage(dict.stamps.peak, { name });
  if (marks.intercourse) name = formatMessage(dict.stamps.intercourse, { name });
  return name;
}
