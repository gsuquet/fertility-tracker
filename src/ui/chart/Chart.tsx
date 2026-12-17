import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import { readStorage, writeStorage } from '../../utils/storage';
import { STORAGE_CHART_HINT_SEEN_KEY } from '../../utils/storageKeys';
import { getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { Dialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { Stamp } from '../components/Stamp';
import { dayView, guideKeyOf } from '../model/day';
import { DayCard } from '../today/DayCard';
import type { Align, ChartCell, ChartRow } from './chartModel';
import { buildChart, columnLabel } from './chartModel';
import './chart.css';

const LONG_PRESS = 500;

/** The paper chart: one row for each cycle, with the code or the stamp of each day. */
export function Chart() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().chart;
  const [align, setAlign] = createSignal<Align>('day');
  const [mode, setMode] = createSignal<'codes' | 'stamps'>('codes');
  const [hint, setHint] = createSignal(readStorage(STORAGE_CHART_HINT_SEEN_KEY) !== 'true');
  const [tip, setTip] = createSignal<string | null>(null);
  const [open, setOpen] = createSignal(false);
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

  const syncScroll = (event: Event) => {
    const source = event.currentTarget as HTMLElement;
    for (const row of document.querySelectorAll<HTMLElement>('.chart-scroll')) {
      if (row !== source && Math.abs(row.scrollLeft - source.scrollLeft) > 1) {
        row.scrollLeft = source.scrollLeft;
      }
    }
  };

  createEffect(
    () => [chart(), mode()],
    () => {
      const frame = requestAnimationFrame(() => {
        for (const row of document.querySelectorAll<HTMLElement>('.chart-scroll')) {
          row.scrollLeft = row.scrollWidth;
        }
      });
      return () => cancelAnimationFrame(frame);
    }
  );

  const segment = (label: string, on: boolean, choose: () => void) => (
    <button type="button" aria-pressed={on ? 'true' : 'false'} onClick={choose}>
      {label}
    </button>
  );

  const phaseText = (cell: ChartCell) =>
    cell.phase === 'count'
      ? i18n.format(i18n.dict().today.phases.count, { n: cell.count as number })
      : i18n.dict().today.phaseNames[cell.phase];

  const cellView = (row: ChartRow, cell: ChartCell) => {
    const isToday = cell.date === today;
    const peak = !!cell.obs?.isPeakDay;
    const selected = () => open() && nav.selected() === cell.date;
    return (
      <button
        type="button"
        class={['chart-cell', { 'chart-today': isToday, 'chart-selected': selected() }]}
        aria-label={i18n.format(t().cell, {
          date: i18n.date(cell.date, { weekday: 'short', day: 'numeric', month: 'short' }),
          n: row.number,
          day: cell.cycleDay,
          phase: phaseText(cell),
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
        <Show when={isToday || peak}>
          <span class={['chart-tag', { 'chart-tag-peak': !isToday }]}>
            {isToday ? t().tagToday : t().tagPeak}
          </span>
        </Show>
      </button>
    );
  };

  const tipView = (row: ChartRow) => {
    const cell = () =>
      row.cells.find(c => 'date' in c && c.date === tip()) as ChartCell | undefined;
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
                <span>{info().short}</span>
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
        <For each={chart().rows}>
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
      </Show>
      <Show when={open()}>
        <Dialog labelledBy="chart-day-title" onClose={() => setOpen(false)} class="sheet chart-day">
          <header class="sheet-head">
            <h2 id="chart-day-title">
              {i18n.date(nav.selected(), { weekday: 'long', day: 'numeric', month: 'long' })}
            </h2>
            <button
              type="button"
              class="icon-button"
              aria-label={i18n.dict().app.close}
              onClick={() => setOpen(false)}
            >
              <Icon name="close" />
            </button>
          </header>
          <div class="sheet-body">
            <DayCard day={dayView(data.observations(), data.cycles(), nav.selected())} />
            <button
              type="button"
              class="button-secondary"
              onClick={() => {
                setOpen(false);
                nav.go('today');
              }}
            >
              {t().openToday}
            </button>
          </div>
        </Dialog>
      </Show>
    </div>
  );
}
