import { For, Show, createMemo, createSignal } from 'solid-js';
import { getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { Icon } from '../components/Icon';
import { Stamp } from '../components/Stamp';
import { stampLook } from '../components/stamp';
import type { CycleScore, CycleSummary, Scope } from './insightsModel';
import {
  barsOf,
  cycleScoreOf,
  gaugesOf,
  spansOf,
  stampsOf,
  summarizeCycles,
} from './insightsModel';
import './insights.css';

const STAMP_KEYS = ['R', 'G', 'W', 'L'] as const;

const point = (radius: number, angle: number) =>
  `${(50 + radius * Math.cos(angle)).toFixed(2)} ${(50 + radius * Math.sin(angle)).toFixed(2)}`;

/** A run of days on a small ring of `total` days. */
function arc(from: number, to: number, total: number) {
  const a0 = -Math.PI / 2 + (from / total) * 2 * Math.PI;
  const a1 = -Math.PI / 2 + (to / total) * 2 * Math.PI;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${point(45.5, a0)}A45.5 45.5 0 ${large} 1 ${point(45.5, a1)}L${point(34.5, a1)}A34.5 34.5 0 ${large} 0 ${point(34.5, a0)}Z`;
}

const percent = (value: number, lo: number, hi: number) =>
  `${Math.max(0, Math.min(100, ((value - lo) / (hi - lo)) * 100)).toFixed(1)}%`;

function Gauge(props: {
  label: string;
  value: number | null;
  text: string;
  lo: number;
  hi: number;
  band?: [number, number];
  sub: string;
}) {
  return (
    <div class="gauge">
      <div class="gauge-head">
        <span>{props.label}</span>
        <strong>{props.text}</strong>
      </div>
      <div class="gauge-track" aria-hidden="true">
        <Show when={props.band}>
          {band => (
            <div
              class="gauge-band"
              style={{
                left: percent(band()[0], props.lo, props.hi),
                width: `${(((band()[1] - band()[0]) / (props.hi - props.lo)) * 100).toFixed(1)}%`,
              }}
            />
          )}
        </Show>
        <Show when={props.value !== null}>
          <div
            class="gauge-mark"
            style={{ left: percent(props.value as number, props.lo, props.hi) }}
          />
        </Show>
      </div>
      <div class="gauge-foot">
        <span aria-hidden="true">{props.lo}</span>
        <span>{props.sub}</span>
        <span aria-hidden="true">{props.hi}</span>
      </div>
    </div>
  );
}

/** What takes the place of the score while a cycle has none, or the Peak Day of the score. */
function useScoreText() {
  const { i18n } = useApp();
  return (cycle: CycleSummary, score: CycleScore) => {
    const t = i18n.dict().insights;
    if (score.status === 'noPeak') return t.noPeak;
    if (score.status === 'open') return t.scoreOpen;
    if (score.status === 'missing') return i18n.format(t.scoreMissing, { n: score.logged });
    return i18n.format(t.ringPeak, { n: cycle.peakDay as number });
  };
}

/** The mucus cycle score of each cycle, newest first. */
function ScoreList(props: { cycles: CycleSummary[]; onPick: (cycle: number) => void }) {
  const { i18n } = useApp();
  const t = () => i18n.dict().insights;
  const scoreText = useScoreText();
  return (
    <section class="card insights-scores">
      <div class="insights-title">
        <h2>{t().scoreTitle}</h2>
        <span>{t().scoreScale}</span>
      </div>
      <p class="insights-note">{t().scoreHelp}</p>
      <For each={props.cycles}>
        {cycle => {
          const score = cycleScoreOf(cycle);
          return (
            <button type="button" class="score-row" onClick={() => props.onPick(cycle.number)}>
              <span class="score-row-name">
                <strong>
                  {i18n.format(cycle.isLatest ? t().cycleNow : t().cycle, { n: cycle.number })}
                </strong>
                <small>{scoreText(cycle, score)}</small>
              </span>
              <b>{score.status === 'ready' ? i18n.decimal(score.value) : t().none}</b>
              <Icon name="chevron" size={18} />
            </button>
          );
        }}
      </For>
    </section>
  );
}

/** The mucus cycle score of one cycle, with its calculation. */
function CycleScoreLine(props: { cycle: CycleSummary }) {
  const { i18n } = useApp();
  const t = () => i18n.dict().insights;
  const scoreText = useScoreText();
  const score = () => cycleScoreOf(props.cycle);
  return (
    <div class="score-line">
      <div class="score-line-head">
        <span>{t().scoreTitle}</span>
        <strong>
          {(() => {
            const result = score();
            return result.status === 'ready'
              ? i18n.format(t().outOf16, { n: i18n.decimal(result.value) })
              : t().none;
          })()}
        </strong>
      </div>
      <p class="insights-note">
        {(() => {
          const result = score();
          return result.status === 'ready'
            ? i18n.format(t().scoreSum, { points: result.points.join(' + '), sum: result.sum })
            : scoreText(props.cycle, result);
        })()}
      </p>
    </div>
  );
}

/** What the cycles show: the usual numbers, the last rings, the mucus score and the stamps. */
export function Insights() {
  const { i18n, data } = useApp();
  const t = () => i18n.dict().insights;
  const today = getTodayStr();
  const cycles = createMemo(() => summarizeCycles(data.cycles(), today));
  const [scope, setScope] = createSignal<Scope>('all');
  const order = () => ['all' as Scope, ...cycles().map(c => c.number)];
  const position = () => Math.max(0, order().indexOf(scope()));
  const chosen = () => {
    const value = scope();
    return value === 'all' ? null : (cycles().find(c => c.number === value) ?? null);
  };
  const gauges = () => gaugesOf(cycles(), chosen() ? scope() : 'all');
  const stamps = () => stampsOf(cycles(), chosen() ? scope() : 'all');
  const days = (n: number) => i18n.plural(t().days, n);
  const cycleTitle = (c: CycleSummary) =>
    i18n.format(c.isLatest ? t().cycleNow : t().cycle, { n: c.number });
  const short = (date: string) => i18n.date(date, { day: 'numeric', month: 'short' });

  const sub = (all: string, one: () => string) => (chosen() ? one() : all);
  const soFar = () => (chosen()?.isLatest ? t().soFar : '');
  const lastThree = () => cycles().slice(0, 3);
  const ringTotal = () => Math.max(28, ...lastThree().map(c => c.length));

  return (
    <div class="insights">
      <Show when={cycles().length} fallback={<p class="insights-empty">{t().empty}</p>}>
        <div class="insights-scope">
          <button
            type="button"
            class="icon-button"
            aria-label={t().olderScope}
            disabled={position() >= order().length - 1}
            onClick={() => setScope(order()[position() + 1] as Scope)}
          >
            <Icon name="left" />
          </button>
          <h2 aria-live="polite">
            {(() => {
              const cycle = chosen();
              return cycle ? cycleTitle(cycle) : t().all;
            })()}
          </h2>
          <button
            type="button"
            class="icon-button"
            aria-label={t().newerScope}
            disabled={position() === 0}
            onClick={() => setScope(order()[position() - 1] as Scope)}
          >
            <Icon name="right" />
          </button>
        </div>

        <section class="card insights-gauges">
          <Gauge
            label={t().gauges.length}
            value={gauges().length}
            text={gauges().length === null ? t().none : days(gauges().length as number)}
            lo={15}
            hi={50}
            band={[21, 38]}
            sub={sub(i18n.plural(t().averageOf, gauges().completed), soFar)}
          />
          <Gauge
            label={t().gauges.afterPeak}
            value={gauges().afterPeak}
            text={gauges().afterPeak === null ? t().none : days(gauges().afterPeak as number)}
            lo={0}
            hi={25}
            band={[9, 17]}
            sub={sub(t().averageCompleted, soFar)}
          />
          <Gauge
            label={t().gauges.peakDay}
            value={gauges().peakDay}
            text={
              gauges().peakDay === null
                ? t().none
                : i18n.format(chosen() ? t().peakOn : t().peakAround, {
                    n: Math.round(gauges().peakDay as number),
                  })
            }
            lo={1}
            hi={30}
            sub={sub(t().averageDay, () => {
              const cycle = chosen();
              if (!cycle?.peakDate) return t().fromObservations;
              const date = short(cycle.peakDate);
              return cycle.peakOpen ? i18n.format(t().peakOpen, { date }) : date;
            })}
          />
          <Gauge
            label={t().gauges.intercourse}
            value={gauges().intercourse}
            text={gauges().intercourse === null ? t().none : days(gauges().intercourse as number)}
            lo={0}
            hi={15}
            sub={sub(i18n.plural(t().averageOf, gauges().completed), soFar)}
          />
          <p class="insights-note">{t().usual}</p>
        </section>

        <section class="card insights-rings">
          <h2>{t().ringsTitle}</h2>
          <div class="rings">
            <For each={lastThree()}>
              {cycle => {
                const peak = () =>
                  cycle.peakDay === null
                    ? t().noPeak
                    : i18n.format(cycle.peakOpen ? t().ringPeakOpen : t().ringPeak, {
                        n: cycle.peakDay,
                      });
                const length = () =>
                  cycle.isLatest
                    ? i18n.format(t().ongoing, { days: days(cycle.length) })
                    : days(cycle.length);
                return (
                  <button
                    type="button"
                    class="ring-pick"
                    aria-pressed={scope() === cycle.number ? 'true' : 'false'}
                    aria-label={i18n.format(t().ringLabel, {
                      n: cycle.number,
                      days: length(),
                      peak: peak(),
                    })}
                    onClick={() => setScope(cycle.number)}
                  >
                    <svg width="84" height="84" viewBox="0 0 100 100" aria-hidden="true">
                      <circle class="ring-track" cx="50" cy="50" r="40" />
                      <For each={spansOf(cycle)}>
                        {span => (
                          <path
                            class={`ring-span span-${span.key}`}
                            d={arc(span.from - 1 + 0.04, span.to - 0.04, ringTotal())}
                          />
                        )}
                      </For>
                    </svg>
                    <strong>{i18n.format(t().cycle, { n: cycle.number })}</strong>
                    <span>{length()}</span>
                    <span class="ring-pick-peak">{peak()}</span>
                  </button>
                );
              }}
            </For>
          </div>
          <p class="insights-note">
            {lastThree().length > 1 ? `${i18n.format(t().sameScale, { n: ringTotal() })} ` : ''}
            {t().tapRing}
          </p>
        </section>

        <Show when={chosen()}>
          {cycle => {
            const bars = () => barsOf(cycle());
            return (
              <section class="card insights-mucus">
                <div class="insights-title">
                  <h2>{t().mucusTitle}</h2>
                  <span>{t().mucusScale}</span>
                </div>
                <div
                  class="bars"
                  role="img"
                  aria-label={
                    i18n.format(t().mucusLabel, { n: cycle().number }) +
                    (cycle().peakDay === null || cycle().peakOpen
                      ? ''
                      : i18n.format(t().mucusPeak, { n: cycle().peakDay as number }))
                  }
                >
                  <div class="bars-plot">
                    <For each={bars()}>
                      {bar => (
                        <div class="bar-column">
                          <span class="bar-value">{bar.labelled ? bar.score : ''}</span>
                          <div
                            class={['bar', { 'bar-fertile': bar.fertile, 'bar-peak': bar.peak }]}
                            style={{
                              height: `${bar.score === null ? 0 : Math.max(3, bar.score * 5.6)}px`,
                            }}
                          />
                        </div>
                      )}
                    </For>
                  </div>
                  <div class="bars-row" aria-hidden="true">
                    <For each={bars()}>
                      {bar => <span class="bar-p">{bar.peak ? 'P' : ''}</span>}
                    </For>
                  </div>
                  <div class="bars-row" aria-hidden="true">
                    <For each={bars()}>
                      {bar => <span class={`mini mini-${stampLook(bar.cell.kind).key}`} />}
                    </For>
                  </div>
                  <div class="bars-row bars-axis" aria-hidden="true">
                    <For each={bars()}>
                      {bar => (
                        <span>
                          {bar.cycleDay === 1 || bar.cycleDay % 7 === 0 ? bar.cycleDay : ''}
                        </span>
                      )}
                    </For>
                  </div>
                </div>
                <div class="bars-key" aria-hidden="true">
                  <span>
                    <i class="key-low" />
                    {t().otherDays}
                  </span>
                  <span>
                    <i class="key-fertile" />
                    {t().fertileDays}
                  </span>
                  <span>
                    <i class="key-peak" />
                    <b>P</b> {t().peakKey}
                  </span>
                </div>
                <CycleScoreLine cycle={cycle()} />
              </section>
            );
          }}
        </Show>

        <Show when={!chosen()}>
          <ScoreList cycles={cycles()} onPick={setScope} />
        </Show>

        <section class="card insights-stamps">
          <h2>{t().stampsTitle}</h2>
          <For each={STAMP_KEYS}>
            {key => {
              const share = () => Math.round((stamps().totals[key] / stamps().total) * 100);
              const kind = { R: 'RED', G: 'DARK_GREEN', W: 'WHITE_BABY', L: 'LIGHT_GREEN_BABY_1' }[
                key
              ] as 'RED';
              return (
                <div class="stamp-row">
                  <Stamp kind={kind} size={24} decorative />
                  <span class="stamp-row-name">{t().stampNames[key]}</span>
                  <div class="stamp-row-track">
                    <div class={`stamp-row-bar bar-${key}`} style={{ width: `${share()}%` }} />
                  </div>
                  <span class="stamp-row-count">
                    <b>{stamps().totals[key]}</b> <small>{share()}%</small>
                  </span>
                </div>
              );
            }}
          </For>
          <div class="stamp-row-total">
            <span>{t().afterPeakNormal}</span>
            <b>{gauges().afterPeak === null ? t().none : days(gauges().afterPeak as number)}</b>
          </div>
        </section>
        <p class="insights-note">{t().disclaimer}</p>
      </Show>
    </div>
  );
}
