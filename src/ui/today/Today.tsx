import { Show, createMemo, onSettled } from 'solid-js';
import { addDays, getTodayStr } from '../../utils/dateUtils';
import { attachDaySwipe } from '../components/gestures';
import { useApp } from '../app/context';
import { dayView } from '../model/day';
import { CycleRing } from './CycleRing';
import { DayCard } from './DayCard';
import { MissedDays } from './MissedDays';
import { UnusualBleedingNews } from './UnusualBleedingNews';
import './today.css';

export function Today() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().today;
  const day = createMemo(() => dayView(data.observations(), data.cycles(), nav.selected()));
  const phase = () =>
    day().phase === 'count'
      ? i18n.format(t().phases.count, { n: day().count as number })
      : t().phases[day().phase];
  let page!: HTMLDivElement;
  // A swipe to the left opens the next day, never a day after today
  onSettled(() =>
    attachDaySwipe(
      page,
      direction => nav.select(addDays(nav.selected(), direction === 'next' ? 1 : -1)),
      direction => direction === 'prev' || nav.selected() < getTodayStr()
    )
  );
  return (
    <div
      class="today"
      ref={el => {
        page = el;
      }}
    >
      <div class="status-chips">
        <Show
          when={day().cycle}
          fallback={<span class="chip-status chip-cycle">{t().noCycle}</span>}
        >
          {cycle => (
            <>
              <span class="chip-status chip-cycle">
                {i18n.format(t().cycle, { n: cycle().number })}
              </span>
              <span class="chip-status">
                {i18n.format(t().day, { n: day().cycleDay as number })}
              </span>
            </>
          )}
        </Show>
        <span class="chip-status chip-phase" data-phase={day().phase}>
          {phase()}
        </span>
      </div>
      <Show when={!data.readOnly && nav.selected() === getTodayStr()}>
        <UnusualBleedingNews />
      </Show>
      <DayCard day={day()} />
      <Show when={!data.readOnly && nav.selected() === getTodayStr()}>
        <MissedDays />
      </Show>
      <Show when={day().cycle}>
        {cycle => (
          <section class="card ring-card">
            <CycleRing cycle={cycle()} />
          </section>
        )}
      </Show>
    </div>
  );
}
