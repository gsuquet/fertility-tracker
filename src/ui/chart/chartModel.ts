import { getCycleEndDate } from '../../domain/cycleBoundaryDetector';
import type { Cycle, Observation } from '../../types/crms';
import { addDays, getDaysDifference } from '../../utils/dateUtils';
import type { StampKind } from '../components/stamp';
import type { Phase } from '../model/day';
import { phaseOf, stampKindOf } from '../model/day';

export type Align = 'day' | 'peak';

export interface ChartCell {
  date: string;
  cycleDay: number;
  obs: Observation | undefined;
  kind: StampKind;
  phase: Phase;
  count: number | null;
}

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
  cells: (ChartCell | ChartBlank)[];
}

export interface Chart {
  /** The column of the Peak Day when the rows line up on it. */
  peakColumn: number | null;
  columns: number;
  rows: ChartRow[];
}

const peakIndexOf = (cycle: Cycle) => {
  const peak = cycle.observations.find(o => o.isPeakDay);
  return peak ? getDaysDifference(cycle.startDate, peak.date) : null;
};

/** The chart: one row for each cycle, newest first, lined up on day 1 or on the Peak Day. */
export function buildChart(cycles: Cycle[], today: string, align: Align): Chart {
  const peaks = cycles.map(peakIndexOf);
  const before = Math.max(0, ...peaks.map(p => p ?? 0));
  const byPeak = align === 'peak' && peaks.some(p => p !== null);
  const rows = cycles.map((cycle, index) => {
    const isLatest = index === 0;
    const end = isLatest ? today : getCycleEndDate(cycle);
    const length = getDaysDifference(cycle.startDate, end) + 1;
    const peak = peaks[index] ?? null;
    const shift = byPeak && peak !== null ? before - peak : 0;
    const byDate = new Map(cycle.observations.map(o => [o.date, o]));
    const peakDate = peak === null ? undefined : addDays(cycle.startDate, peak);
    const days = Array.from({ length }, (_, i): ChartCell => {
      const date = addDays(cycle.startDate, i);
      const obs = byDate.get(date);
      const kind = stampKindOf(obs);
      return {
        date,
        cycleDay: i + 1,
        obs,
        kind,
        phase: phaseOf(obs, peakDate),
        count: kind.startsWith('LIGHT_GREEN') ? Number(kind.slice(-1)) : null,
      };
    });
    return {
      number: cycles.length - index,
      isLatest,
      start: cycle.startDate,
      end,
      length,
      missing: days.filter(d => !d.obs && d.date < today).length,
      shift,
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
