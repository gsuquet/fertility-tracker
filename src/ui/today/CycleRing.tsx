import { For, Show, createMemo } from 'solid-js';
import { getCycleEndDate } from '../../domain/cycleBoundaryDetector';
import { addDays, getDaysDifference, getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { stampLook } from '../components/stamp';
import { phaseOf, stampKindOf } from '../model/day';
import type { CycleOn } from '../model/day';
import { INNER, OUTER, at, phaseArc, phaseLabel, segment } from './ringGeometry';
import './cycleRing.css';

type RunKey = 'bleed' | 'dry' | 'fertile' | 'count' | 'yellow' | 'none';

const runKeyOf = (key: ReturnType<typeof stampLook>['key']): RunKey =>
  (
    ({
      red: 'bleed',
      green: 'dry',
      white: 'fertile',
      lightGreen: 'count',
      yellow: 'yellow',
    }) as const
  )[key as 'red'] ?? 'none';

const BABY =
  'M0 -8.6a3.7 3.7 0 1 1 0 7.4a3.7 3.7 0 0 1 0-7.4zM-6.2 8.6c0-5.2 2.6-8.4 6.2-8.4s6.2 3.2 6.2 8.4z';
const DROP = 'M0 -8.5c2.8 3.6 5.4 6.7 5.4 9.9a5.4 5.4 0 0 1-10.8 0c0-3.2 2.6-6.3 5.4-9.9z';

/**
 * Ring E: a stamp for each day of the cycle, the named phases around it, and the selected day in
 * the middle. The slider in the middle moves the selected day with the arrow keys.
 */
export function CycleRing(props: { cycle: CycleOn; isLatest: boolean }) {
  const { i18n, nav } = useApp();
  const t = () => i18n.dict().ring;
  const start = () => props.cycle.cycle.startDate;
  const end = () => (props.isLatest ? getTodayStr() : getCycleEndDate(props.cycle.cycle));
  const length = () => getDaysDifference(start(), end()) + 1;
  const total = () => Math.max(28, length() + (props.isLatest ? 3 : 0));
  const selectedIndex = () => getDaysDifference(start(), nav.selected());

  const days = createMemo(() => {
    const byDate = new Map(props.cycle.cycle.observations.map(o => [o.date, o]));
    return Array.from({ length: length() }, (_, index) => {
      const date = addDays(start(), index);
      const obs = byDate.get(date);
      const kind = stampKindOf(obs);
      return { index, date, obs, kind, look: stampLook(kind) };
    });
  });

  const runs = createMemo(() => {
    const list: { key: RunKey; from: number; to: number }[] = [];
    for (const day of days()) {
      const key = runKeyOf(day.look.key);
      const last = list.at(-1);
      if (last && last.key === key) last.to = day.index;
      else list.push({ key, from: day.index, to: day.index });
    }
    // Days without a stamp between two days of one phase keep the line of the phase
    return list
      .flatMap((run, i) => {
        const before = list[i - 1];
        const after = list[i + 1];
        return run.key === 'none' && before && after && before.key === after.key
          ? [{ ...run, key: before.key }]
          : [run];
      })
      .reduce<typeof list>((merged, run) => {
        const last = merged.at(-1);
        if (last && last.key === run.key) last.to = run.to;
        else merged.push({ ...run });
        return merged;
      }, [])
      .filter(run => run.key !== 'none');
  });

  const peakIndex = () => days().findIndex(day => day.obs?.isPeakDay);
  const peakDate = () => props.cycle.peakDate;
  const dayText = (index: number) => {
    const day = days()[index] as ReturnType<typeof days>[number];
    const phase = phaseOf(day.obs, peakDate());
    const phaseName = i18n.dict().today.phaseNames[phase];
    return i18n.format(t().dayText, {
      date: i18n.date(day.date, { weekday: 'short', day: 'numeric', month: 'short' }),
      day: index + 1,
      phase: day.obs?.stamp.startsWith('LIGHT_GREEN')
        ? `${phaseName} ${day.look.count}`
        : phaseName,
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
    nav.select(addDays(start(), next));
  };

  const centerText = () => {
    const peak = peakDate();
    if (!peak) {
      return {
        label: t().peakDay,
        value: '—',
        line: props.isLatest ? t().notFound : t().noneThisCycle,
      };
    }
    const distance = getDaysDifference(peak, nav.selected());
    return {
      label: distance >= 0 ? t().sincePeak : t().beforePeak,
      value: i18n.plural(t().days, Math.abs(distance)),
      line: i18n.format(t().peakOn, { date: i18n.date(peak, { day: 'numeric', month: 'short' }) }),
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
        <Show when={peakIndex() >= 0}>
          {(() => {
            const place = () => at(INNER - 17, peakIndex(), total());
            return (
              <g class="ring-p">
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
          })()}
        </Show>
      </svg>
      {/* biome-ignore lint/a11y/useFocusableInteractive: Solid 2 writes tabindex in lower case, which the rule does not read */}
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
