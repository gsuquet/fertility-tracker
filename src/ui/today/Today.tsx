import { Show, createMemo } from 'solid-js';
import { useApp } from '../app/context';
import { dayView } from '../model/day';
import { CycleRing } from './CycleRing';
import { DayCard } from './DayCard';
import './today.css';

export function Today() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().today;
  const day = createMemo(() => dayView(data.observations(), data.cycles(), nav.selected()));
  const phase = () =>
    day().phase === 'count'
      ? i18n.format(t().phases.count, { n: day().count as number })
      : t().phases[day().phase];
  return (
    <div class="today">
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
      <DayCard day={day()} />
      <Show when={day().cycle}>
        {cycle => (
          <section class="card ring-card">
            <CycleRing cycle={cycle()} isLatest={cycle().number === data.cycles().length} />
          </section>
        )}
      </Show>
    </div>
  );
}
