import { For, Show, createMemo } from 'solid-js';
import type { NumberedCycle } from '../../domain/cycleDays';
import { cycleDayOf, daysOfCycle, shownSpan } from '../../domain/cycleDays';
import { addDays, getDaysDifference, getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { stampLook } from '../components/stamp';
import { INNER, OUTER, at, phaseArc, phaseLabel, segment } from './ringGeometry';
import { ringRuns } from './ringRuns';
import './cycleRing.css';

const BABY =
  'M0 -8.6a3.7 3.7 0 1 1 0 7.4a3.7 3.7 0 0 1 0-7.4zM-6.2 8.6c0-5.2 2.6-8.4 6.2-8.4s6.2 3.2 6.2 8.4z';
const DROP = 'M0 -8.5c2.8 3.6 5.4 6.7 5.4 9.9a5.4 5.4 0 0 1-10.8 0c0-3.2 2.6-6.3 5.4-9.9z';

/**
 * Ring E: a stamp for each day of the cycle, the named phases around it, and the selected day in
 * the middle. The slider in the middle moves the selected day with the arrow keys.
 */
export function CycleRing(props: { cycle: NumberedCycle }) {
  const { i18n, nav } = useApp();
  const t = () => i18n.dict().ring;
  const shown = createMemo(() => daysOfCycle(props.cycle, getTodayStr(), nav.selected()));
  // Not from the memo: after midnight, the keys must reach the new day
  const length = () => shownSpan(props.cycle, getTodayStr(), nav.selected()).length;
  const total = () => Math.max(28, length() + (props.cycle.isLatest ? 3 : 0));
  const selectedIndex = () => cycleDayOf(props.cycle.cycle, nav.selected()) - 1;
  const days = createMemo(() =>
    shown().days.map(day => ({ ...day, index: day.cycleDay - 1, look: stampLook(day.kind) }))
  );
  const runs = createMemo(() =>
    ringRuns(shown().days).map(({ key, from, to }) => ({ key, from: from - 1, to: to - 1 }))
  );
  const peakDate = () => props.cycle.peakDate;
  const dayText = (index: number) => {
    const day = days()[index] as ReturnType<typeof days>[number];
    const phaseName = i18n.dict().today.phaseNames[day.phase];
    return i18n.format(t().dayText, {
      date: i18n.date(day.date, { weekday: 'short', day: 'numeric', month: 'short' }),
      day: day.cycleDay,
      phase: day.count ? `${phaseName} ${day.count}` : phaseName,
    });
  };

  const move = (event: KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowDown: -1,
      ArrowRight: 1,
      ArrowUp: 1,
      PageDown: -7,
      PageUp: 7,
      Home: -Infinity,
      End: Infinity,
    };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = Math.min(length() - 1, Math.max(0, selectedIndex() + step));
    nav.select(addDays(shown().start, next));
  };

  const centerText = () => {
    const peak = peakDate();
    if (!peak) {
      return {
        label: t().peakDay,
        value: '—',
        line: props.cycle.isLatest ? t().notFound : t().noneThisCycle,
      };
    }
    const distance = getDaysDifference(peak, nav.selected());
    const open = props.cycle.peakOpen;
    const since = open ? t().sincePeakOpen : t().sincePeak;
    const before = open ? t().beforePeakOpen : t().beforePeak;
    return {
      label: distance >= 0 ? since : before,
      value: i18n.plural(t().days, Math.abs(distance)),
      line: i18n.format(open ? t().peakOpenOn : t().peakOn, {
        date: i18n.date(peak, { day: 'numeric', month: 'short' }),
      }),
    };
  };

  return (
    <div class="cycle-ring">
      <svg viewBox="0 0 300 300" aria-hidden="true">
        <For each={runs()}>
          {run => (
            <path
              class={['ring-arc', `ring-arc-${run.key}`]}
              d={phaseArc(run.from, run.to, total())}
            />
          )}
        </For>
        <For each={runs().filter(run => run.key !== 'yellow' && run.to - run.from >= 2)}>
          {run => {
            const place = () => phaseLabel(run.from, run.to, total());
            return (
              <text
                class="ring-label"
                x={place().x}
                y={place().y}
                transform={place().transform}
                text-anchor="middle"
                dominant-baseline="middle"
              >
                {t().phaseArcs[run.key as 'bleed']}
              </text>
            );
          }}
        </For>
        <For each={Array.from({ length: total() - length() }, (_, i) => length() + i)}>
          {index => <path class="ring-day ring-future" d={segment(index, total())} />}
        </For>
        <For each={days()}>
          {day => {
            const selected = () => day.index === selectedIndex();
            const middle = () =>
              at(selected() ? (INNER - 8 + OUTER) / 2 : (INNER + OUTER) / 2, day.index, total());
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: a tap shortcut; the slider in the middle is the keyboard way
              <g
                class={[
                  'ring-day',
                  `stamp-${day.look.key}`,
                  { 'ring-selected': selected(), 'ring-peak': !!day.obs?.isPeakDay },
                ]}
                onClick={() => nav.select(day.date)}
              >
                <Show when={selected()}>
                  <path class="ring-halo" d={segment(day.index, total(), INNER - 8, OUTER, true)} />
                </Show>
                <path
                  d={
                    selected()
                      ? segment(day.index, total(), INNER - 8, OUTER, true)
                      : segment(day.index, total())
                  }
                />
                <Show when={day.look.drop}>
                  <path
                    class="ring-glyph"
                    d={DROP}
                    transform={`translate(${middle().x.toFixed(1)} ${middle().y.toFixed(1)}) scale(0.5)`}
                  />
                </Show>
                <Show when={day.look.baby}>
                  <path
                    class="ring-glyph"
                    d={BABY}
                    transform={`translate(${middle().x.toFixed(1)} ${(middle().y - (day.look.count ? 3 : 0)).toFixed(1)}) scale(${day.look.count ? 0.38 : 0.46})`}
                  />
                </Show>
                <Show when={day.look.count}>
                  {count => (
                    <text
                      class="ring-count"
                      x={middle().x.toFixed(1)}
                      y={(middle().y + 9).toFixed(1)}
                      text-anchor="middle"
                    >
                      {count()}
                    </text>
                  )}
                </Show>
              </g>
            );
          }}
        </For>
        <For each={[7, 14, 21, 28, 35].filter(week => week <= total())}>
          {week => {
            const place = () => at(68, week - 1, total());
            return (
              <text
                class="ring-week"
                x={place().x.toFixed(1)}
                y={(place().y + 3).toFixed(1)}
                text-anchor="middle"
              >
                {week}
              </text>
            );
          }}
        </For>
        <Show when={shown().peak}>
          {peak => {
            const place = () => at(INNER - 17, peak().cycleDay - 1, total());
            return (
              <g class={['ring-p', { 'ring-p-open': props.cycle.peakOpen }]}>
                <circle cx={place().x.toFixed(1)} cy={place().y.toFixed(1)} r="10" />
                <text
                  x={place().x.toFixed(1)}
                  y={(place().y + 3.5).toFixed(1)}
                  text-anchor="middle"
                >
                  P
                </text>
              </g>
            );
          }}
        </Show>
      </svg>
      <div
        class="ring-center"
        role="slider"
        tabindex="0"
        aria-label={i18n.format(t().label, {
          n: props.cycle.number,
          day: selectedIndex() + 1,
          length: length(),
        })}
        aria-valuemin={1}
        aria-valuemax={length()}
        aria-valuenow={selectedIndex() + 1}
        aria-valuetext={dayText(selectedIndex())}
        onKeyDown={move}
      >
        <span class="ring-since-label">{centerText().label}</span>
        <span class="ring-since-value">{centerText().value}</span>
        <span class="ring-peak-line">{centerText().line}</span>
      </div>
    </div>
  );
}
