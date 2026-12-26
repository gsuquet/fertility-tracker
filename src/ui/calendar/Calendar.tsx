import { For, Show, createMemo, createSignal } from 'solid-js';
import { peakMark } from '../../domain/cycleDays';
import { getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { phaseLabel } from '../i18n/labels';
import { Icon } from '../components/Icon';
import { Stamp } from '../components/Stamp';
import { DaySheet } from '../today/DaySheet';
import { monthDays, shiftMonth } from './calendarModel';
import './calendar.css';

/** A month of stamps and codes. A day opens over the page. */
export function Calendar() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().calendar;
  const today = getTodayStr();
  const [month, setMonth] = createSignal(() => nav.selected().slice(0, 7));
  const [open, setOpen] = createSignal(false);
  const days = createMemo(() => monthDays(month(), data.observations(), data.cycles()));
  const weekdays = () =>
    Array.from({ length: 7 }, (_, i) =>
      i18n.date(`2026-01-${String(5 + i).padStart(2, '0')}`, { weekday: 'short' })
    );
  const title = () => {
    const text = i18n.date(`${month()}-15`, { month: 'long', year: 'numeric' });
    return text.charAt(0).toUpperCase() + text.slice(1);
  };

  return (
    <div class="calendar">
      <div class="calendar-nav">
        <button
          type="button"
          class="icon-button"
          aria-label={t().previous}
          onClick={() => setMonth(shiftMonth(month(), -1))}
        >
          <Icon name="left" />
        </button>
        <h2>{title()}</h2>
        <button
          type="button"
          class="icon-button"
          aria-label={t().next}
          disabled={month() >= today.slice(0, 7)}
          onClick={() => setMonth(shiftMonth(month(), 1))}
        >
          <Icon name="right" />
        </button>
      </div>
      <div class="calendar-weekdays" aria-hidden="true">
        <For each={weekdays()}>{name => <span>{name}</span>}</For>
      </div>
      <div class="card calendar-grid">
        <For each={days()}>
          {day => (
            <button
              type="button"
              class={[
                'calendar-day',
                {
                  'calendar-out': !day.inMonth,
                  'calendar-today': day.date === today,
                  'calendar-selected': open() && nav.selected() === day.date,
                },
              ]}
              disabled={day.date > today}
              aria-label={
                i18n.format(t().cell, {
                  date: i18n.date(day.date, { weekday: 'long', day: 'numeric', month: 'long' }),
                  phase: phaseLabel(i18n, day),
                }) + (day.date === today ? t().today : '')
              }
              onClick={() => {
                nav.select(day.date);
                setMonth(day.date.slice(0, 7));
                setOpen(true);
              }}
            >
              <span class="calendar-number">{Number(day.date.slice(8))}</span>
              <Show when={day.date <= today}>
                <Stamp
                  kind={day.kind}
                  size={26}
                  peak={peakMark(day)}
                  intercourse={day.obs?.intercourse}
                  decorative
                />
              </Show>
              <span class="mono calendar-code">{day.obs?.codeString ?? ''}</span>
              <Show when={day.cycleStart}>
                {n => <span class="calendar-mark">{i18n.format(t().cycleStart, { n: n() })}</span>}
              </Show>
            </button>
          )}
        </For>
      </div>
      <button type="button" class="calendar-colors" onClick={() => nav.openGuide('all')}>
        <Icon name="info" size={18} />
        {t().colors}
      </button>
      <Show when={open()}>
        <DaySheet onClose={() => setOpen(false)} />
      </Show>
    </div>
  );
}
