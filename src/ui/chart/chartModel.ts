import type { CycleDay } from '../../domain/cycleDays';
import { cycleDayOf, daysOfCycle, numberCycles } from '../../domain/cycleDays';
import type { Cycle } from '../../types/crms';

export type Align = 'day' | 'peak';

export interface ChartBlank {
  blank: number;
}

export interface ChartRow {
  number: number;
  isLatest: boolean;
  start: string;
  end: string;
  length: number;
  missing: number;
  /** One entry for each column: a blank where the row has no day. */
  cells: (CycleDay | ChartBlank)[];
}

export interface Chart {
  /** The column of the Peak Day when the rows line up on it. */
  peakColumn: number | null;
  columns: number;
  rows: ChartRow[];
}

/** The chart: one row for each cycle, newest first, lined up on day 1 or on the Peak Day. */
export function buildChart(cycles: Cycle[], today: string, align: Align): Chart {
  const numbered = numberCycles(cycles).map(cycle => ({
    cycle,
    peakIndex: cycle.peakDate ? cycleDayOf(cycle.cycle, cycle.peakDate) - 1 : null,
  }));
  const before = Math.max(0, ...numbered.map(c => c.peakIndex ?? 0));
  const byPeak = align === 'peak' && numbered.some(c => c.peakIndex !== null);
  const rows = numbered.map(({ cycle, peakIndex }) => {
    const { start, end, length, days } = daysOfCycle(cycle, today);
    return {
      number: cycle.number,
      isLatest: cycle.isLatest,
      start,
      end,
      length,
      missing: days.filter(d => !d.obs && d.date < today).length,
      shift: byPeak && peakIndex !== null ? before - peakIndex : 0,
      days,
    };
  });
  const columns = Math.max(0, ...rows.map(r => r.shift + r.length));
  return {
    peakColumn: byPeak ? before : null,
    columns,
    rows: rows.map(({ shift, days, ...row }) => ({
      ...row,
      cells: Array.from(
        { length: columns },
        (_, column) => days[column - shift] ?? { blank: column }
      ),
    })),
  };
}

/** The label above a column: the cycle day, or the distance to the Peak Day. */
export function columnLabel(column: number, peakColumn: number | null): string {
  if (peakColumn === null) return String(column + 1);
  if (column === peakColumn) return 'P';
  return column < peakColumn ? `−${peakColumn - column}` : `+${column - peakColumn}`;
}

/** The room left after a day put at the right edge of a row. */
const EDGE = 16;

/** The scroll of a row that shows a day at its right edge, with the days before it. */
export function scrollToShow(cellRight: number, viewWidth: number): number {
  return Math.max(0, cellRight + EDGE - viewWidth);
}
