import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import type { CycleDay } from '../../domain/cycleDays';
import { peakMark } from '../../domain/cycleDays';
import { readStorage, writeStorage } from '../../utils/storage';
import { STORAGE_CHART_HINT_SEEN_KEY } from '../../utils/storageKeys';
import { getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { phaseLabel } from '../i18n/labels';
import { Icon } from '../components/Icon';
import { Stamp } from '../components/Stamp';
import { guideKeyOf } from '../model/day';
import { DaySheet } from '../today/DaySheet';
import type { Align, ChartRow } from './chartModel';
import { buildChart, columnLabel, scrollToShow } from './chartModel';
import './chart.css';

const LONG_PRESS = 500;
/** The rows drawn at first, and added at each tap: a long chart stays fast to open. */
const ROWS_PAGE = 6;

/** The paper chart: one row for each cycle, with the code or the stamp of each day. */
export function Chart() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().chart;
  const [align, setAlign] = createSignal<Align>('day');
  const [mode, setMode] = createSignal<'codes' | 'stamps'>('codes');
  const [hint, setHint] = createSignal(readStorage(STORAGE_CHART_HINT_SEEN_KEY) !== 'true');
  const [tip, setTip] = createSignal<string | null>(null);
  const [open, setOpen] = createSignal(false);
  const [shown, setShown] = createSignal(ROWS_PAGE);
  const today = getTodayStr();
  const chart = createMemo(() => buildChart(data.cycles(), today, align()));
  const short = (date: string) => i18n.date(date, { day: 'numeric', month: 'short' });

  const hideHint = () => {
    writeStorage(STORAGE_CHART_HINT_SEEN_KEY, 'true');
    setHint(false);
  };
  const showTip = (date: string) => {
    setTip(date);
    if (hint()) hideHint();
  };

  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let pressed = false;
  const press = (date: string) => {
    clearTimeout(pressTimer);
    pressed = false;
    pressTimer = setTimeout(() => {
      pressed = true;
      showTip(date);
    }, LONG_PRESS);
  };
  const release = () => clearTimeout(pressTimer);
  const pick = (date: string) => {
    if (pressed) {
      pressed = false;
      return;
    }
    setTip(null);
    nav.select(date);
    setOpen(true);
  };

  /** The scroll of the rows, shared by all: null until the chart puts today in view. */
  let left: number | null = null;
  const scrolls = () => document.querySelectorAll<HTMLElement>('.chart-scroll');
  /**
   * The scroll given to each row by the chart. A row reports it in a later scroll event: on
   * iOS the row under the finger has moved on by then, and must not be pulled back.
   */
  const given = new WeakMap<HTMLElement, number>();
  const scrollRow = (row: HTMLElement, to: number) => {
    row.scrollLeft = to;
    given.set(row, row.scrollLeft);
  };
  const place = () => {
    if (left === null) {
      const cell = document.querySelector<HTMLElement>('.chart-today');
      if (!cell) return;
      const box = cell.closest('.chart-scroll') as HTMLElement;
      const right =
        cell.getBoundingClientRect().right - box.getBoundingClientRect().left + box.scrollLeft;
      left = scrollToShow(right, box.clientWidth);
    }
    for (const row of scrolls()) scrollRow(row, left);
  };
  const nextFrame = (run: () => void) => {
    const frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  };

  const syncScroll = (event: Event) => {
    const source = event.currentTarget as HTMLElement;
    const echo = given.get(source);
    given.delete(source);
    if (echo !== undefined && Math.abs(source.scrollLeft - echo) <= 1) return;
    left = source.scrollLeft;
    for (const row of scrolls()) {
      if (row !== source && Math.abs(row.scrollLeft - source.scrollLeft) > 1) {
        scrollRow(row, source.scrollLeft);
      }
    }
  };

  const hasRows = createMemo(() => chart().rows.length > 0);
  // A new view of the chart opens on today.
  createEffect(
    () => [align(), mode(), hasRows()],
    () => {
      left = null;
      return nextFrame(place);
    }
  );
  // New days, or more rows, keep the place in the chart.
  createEffect(
    () => [chart(), shown()],
    () => nextFrame(place)
  );

  const segment = (label: string, on: boolean, choose: () => void) => (
    <button type="button" aria-pressed={on ? 'true' : 'false'} onClick={choose}>
      {label}
    </button>
  );

  const cellView = (row: ChartRow, cell: CycleDay) => {
    const isToday = cell.date === today;
    const peak = peakMark(cell);
    const tag = () => {
      if (isToday) return t().tagToday;
      if (peak) return peak === 'open' ? t().tagPeakOpen : t().tagPeak;
      return t().tagUnusual;
    };
    const selected = () => open() && nav.selected() === cell.date;
    return (
      <button
        type="button"
        class={['chart-cell', { 'chart-today': isToday, 'chart-selected': selected() }]}
        aria-label={i18n.format(t().cell, {
          date: i18n.date(cell.date, { weekday: 'short', day: 'numeric', month: 'short' }),
          n: row.number,
          day: cell.cycleDay,
          phase: phaseLabel(i18n, cell),
        })}
        onClick={() => pick(cell.date)}
        onContextMenu={event => {
          event.preventDefault();
          showTip(cell.date);
        }}
        onPointerDown={() => press(cell.date)}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
      >
        <Show when={mode() === 'codes'}>
          <span class="chart-date">{short(cell.date)}</span>
        </Show>
        <Stamp
          kind={cell.kind}
          size={28}
          peak={peak}
          intercourse={cell.obs?.intercourse}
          decorative
        />
        <Show when={mode() === 'codes'}>
          <span class="mono chart-code">{cell.obs ? cell.obs.codeString || t().noCode : ''}</span>
        </Show>
        <Show when={isToday || peak || cell.phase === 'unusual'}>
          <span class={['chart-tag', { 'chart-tag-peak': !isToday && peak !== false }]}>
            {tag()}
          </span>
        </Show>
      </button>
    );
  };

  const tipView = (row: ChartRow) => {
    const cell = () => row.cells.find(c => 'date' in c && c.date === tip()) as CycleDay | undefined;
    return (
      <Show when={cell()}>
        {found => {
          const info = () => i18n.dict().guide.stamps[guideKeyOf(found())];
          return (
            <div class="chart-tip" role="status">
              <div>
                <span>
                  {i18n.format(t().tipDate, {
                    date: short(found().date),
                    code: found().obs?.codeString || t().noCode,
                  })}
                </span>
                <strong>{info().title}</strong>
                <span>
                  {found().phase === 'unusual' ? phaseLabel(i18n, found()) : info().short}
                </span>
                <Show when={found().countsFrom}>
                  {from => <span>{i18n.format(t().tipCountsFrom, { date: short(from()) })}</span>}
                </Show>
              </div>
              <button
                type="button"
                class="icon-button"
                aria-label={i18n.dict().app.close}
                onClick={() => setTip(null)}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          );
        }}
      </Show>
    );
  };

  return (
    <div class="chart">
      <div class="chart-controls">
        <fieldset class="segmented-group">
          <legend>{t().lineUp}</legend>
          <div class="segmented">
            {segment(t().dayOne, align() === 'day', () => setAlign('day'))}
            {segment(t().peak, align() === 'peak', () => setAlign('peak'))}
          </div>
        </fieldset>
        <fieldset class="segmented-group">
          <legend>{t().show}</legend>
          <div class="segmented">
            {segment(t().codes, mode() === 'codes', () => setMode('codes'))}
            {segment(t().stamps, mode() === 'stamps', () => setMode('stamps'))}
          </div>
        </fieldset>
      </div>
      <Show when={hint() && chart().rows.length}>
        <div class="chart-hint">
          <Icon name="info" size={18} />
          <span>{t().hint}</span>
          <button type="button" onClick={hideHint}>
            {t().gotIt}
          </button>
        </div>
      </Show>
      <Show when={chart().rows.length} fallback={<p class="chart-empty">{t().empty}</p>}>
        <For each={chart().rows.slice(0, shown())}>
          {row => (
            <section class="card chart-row">
              <div class="chart-row-head">
                <h2>{i18n.format(row.isLatest ? t().cycleNow : t().cycle, { n: row.number })}</h2>
                <span>
                  {i18n.format(t().range, {
                    start: short(row.start),
                    end: row.isLatest ? t().today : short(row.end),
                    days: i18n.plural(t().days, row.length),
                  })}
                </span>
                <Show when={row.missing}>
                  <span class="chart-missing">{i18n.plural(t().missing, row.missing)}</span>
                </Show>
              </div>
              <div class="chart-scroll" onScroll={syncScroll}>
                <div class={['chart-grid', `chart-${mode()}`]}>
                  <div class="chart-head" aria-hidden="true">
                    <For each={row.cells}>
                      {(_, column) => (
                        <span class={{ 'chart-peak-column': column() === chart().peakColumn }}>
                          {columnLabel(column(), chart().peakColumn)}
                        </span>
                      )}
                    </For>
                  </div>
                  <div class="chart-cells">
                    <For each={row.cells}>
                      {cell =>
                        'blank' in cell ? (
                          <div
                            class={[
                              'chart-blank',
                              { 'chart-peak-column': cell.blank === chart().peakColumn },
                            ]}
                            aria-hidden="true"
                          />
                        ) : (
                          cellView(row, cell)
                        )
                      }
                    </For>
                  </div>
                </div>
              </div>
              {tipView(row)}
            </section>
          )}
        </For>
        <Show when={Math.max(0, Math.min(chart().rows.length - shown(), ROWS_PAGE))}>
          {more => (
            <button
              type="button"
              class="button-secondary chart-more"
              onClick={() => setShown(n => n + ROWS_PAGE)}
            >
              {i18n.plural(t().more, more())}
            </button>
          )}
        </Show>
      </Show>
      <Show when={open()}>
        <DaySheet onClose={() => setOpen(false)} />
      </Show>
    </div>
  );
}
