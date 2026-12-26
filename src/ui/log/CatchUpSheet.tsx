import { For, Show, createSignal, onSettled, untrack } from 'solid-js';
import { numberCycles, peakMark } from '../../domain/cycleDays';
import { usualCodes } from '../../domain/missedDays';
import type { PickedFields } from '../../domain/missedDays';
import { sightingCode, suggestCode } from '../../domain/sightings';
import { hasObservationCode } from '../../domain/stampCalculator';
import { addDays, getTodayStr } from '../../utils/dateUtils';
import { haptic } from '../../utils/haptics';
import { useApp } from '../app/context';
import { Dialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { Stamp } from '../components/Stamp';
import type { DayView } from '../model/day';
import { dayView } from '../model/day';
import { keepLogDraft } from '../state/logDraft';
import { BleedingQuestion } from './BleedingQuestion';
import { MucusReminder } from './MucusReminder';
import { ChipGroup, CodeWarning, codeWords, pressed } from './chips';
import { createLogForm } from './logForm';
import './logSheet.css';
import './catchUp.css';

const WEEK = 7;
const weekFrom = (start: string) => Array.from({ length: WEEK }, (_, i) => addDays(start, i));

function usePhase() {
  const { i18n } = useApp();
  return (day: DayView) => {
    const { phases } = i18n.dict().today;
    return day.phase === 'count'
      ? i18n.format(phases.count, { n: day.count as number })
      : phases[day.phase];
  };
}

/** Seven days with their stamps, around the day in question. */
function Week(props: {
  days: DayView[];
  current?: string;
  canOpen: (date: string) => boolean;
  onOpen: (date: string) => void;
}) {
  const { i18n } = useApp();
  const phase = usePhase();
  return (
    <div class="catch-week">
      <For each={props.days} keyed={day => day.date}>
        {day => (
          <button
            type="button"
            class="catch-day"
            disabled={!props.canOpen(day().date)}
            aria-current={props.current === day().date ? 'date' : undefined}
            aria-label={i18n.format(i18n.dict().calendar.cell, {
              date: i18n.date(day().date, { weekday: 'long', day: 'numeric', month: 'long' }),
              phase: phase(day()),
            })}
            onClick={() => props.onOpen(day().date)}
          >
            <span>{i18n.date(day().date, { weekday: 'short' })}</span>
            <strong>{Number(day().date.slice(-2))}</strong>
            <Stamp kind={day().kind} size={26} peak={peakMark(day())} decorative />
            <span class="mono">{day().obs?.codeString || i18n.dict().catchUp.empty}</span>
          </button>
        )}
      </For>
    </div>
  );
}

function Step(props: {
  date: string;
  dates: string[];
  isLast: boolean;
  onOpen: (date: string) => void;
  onLogged: (undo: () => void) => void;
  onLeft: (undo: () => void) => void;
}) {
  const { i18n, data, lock, sightings } = useApp();
  const t = () => i18n.dict().catchUp;
  const form = createLogForm(() => props.date, data);
  const phase = usePhase();
  const [startError, setStartError] = createSignal(false);
  const [describes, setDescribes] = createSignal(false);
  const ready = () => hasObservationCode(form.fields()) && !form.missingStretch();
  const seen = () => sightings.on(props.date);
  const suggestion = () => suggestCode(seen());
  const week = () => {
    const today = getTodayStr();
    const start = addDays(props.date, -3);
    return weekFrom(addDays(start, WEEK - 1) > today ? addDays(today, 1 - WEEK) : start);
  };
  let title!: HTMLHeadingElement;
  onSettled(() => {
    title.focus();
    return lock.onLock(() => {
      if (form.dirty()) keepLogDraft(form.draft());
    });
  });

  const save = () => {
    if (form.missingCycleStart()) {
      setStartError(true);
      document.getElementById('cycle-start')?.focus();
      return;
    }
    const unsave = form.save();
    const unsettle = sightings.settle(props.date);
    haptic('success');
    props.onLogged(() => {
      unsave();
      unsettle();
    });
  };

  const tile = (code: string, fields: PickedFields, text: () => string) => {
    const isOn = () => {
      const f = form.fields();
      return (
        f.bleeding === fields.bleeding &&
        f.stretch === fields.stretch &&
        f.frequency === fields.frequency &&
        f.modifiers.join() === fields.modifiers.join()
      );
    };
    return (
      <button
        type="button"
        class="catch-tile"
        aria-pressed={pressed(isOn())}
        onClick={() => {
          haptic('light');
          form.pick(
            isOn()
              ? { bleeding: undefined, stretch: undefined, modifiers: [], frequency: undefined }
              : fields
          );
        }}
      >
        <Stamp kind={form.kindWith(fields)} size={30} decorative />
        <span>
          <span class="mono">{code}</span>
          <small>{text()}</small>
        </span>
      </button>
    );
  };

  return (
    <>
      <div class="sheet-body catch-body">
        <Week
          days={week().map(date =>
            ready() ? form.dayOn(date) : dayView(data.observations(), data.cycles(), date)
          )}
          current={props.date}
          canOpen={date => props.dates.includes(date)}
          onOpen={props.onOpen}
        />
        <div>
          <h3
            class="catch-question"
            tabindex="-1"
            ref={el => {
              title = el;
            }}
          >
            {i18n.format(t().question, {
              date: i18n.date(props.date, { weekday: 'long', day: 'numeric', month: 'long' }),
            })}
          </h3>
          <Show when={form.preview().cycle}>
            {cycle => (
              <span class="catch-cycle">
                {i18n.format(i18n.dict().log.cycleDay, {
                  n: cycle().number,
                  day: form.preview().cycleDay as number,
                })}
              </span>
            )}
          </Show>
        </div>
        <Show when={suggestion()}>
          {code => (
            <div class="catch-sightings">
              {tile(code().code, code(), () => i18n.plural(t().fromSightings, seen().length))}
              <ul>
                <For each={seen()}>
                  {sighting => (
                    <li>
                      {i18n.time(sighting.time)} <span class="mono">{sightingCode(sighting)}</span>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          )}
        </Show>
        <fieldset class="log-group">
          <legend>{t().often}</legend>
          <div class="catch-tiles">
            <For each={usualCodes(data.observations(), props.date)}>
              {({ code, fields }) =>
                tile(code, fields, () => codeWords(i18n.dict().log.meanings, fields))
              }
            </For>
          </div>
        </fieldset>
        <BleedingQuestion form={form} error={startError()} />
        <MucusReminder form={form} />
        <label class="log-code-field">
          {t().type}
          <input
            class="mono"
            value={form.text() || undefined}
            onInput={event => form.type(event.currentTarget.value)}
            placeholder={i18n.dict().log.placeholder}
            autocapitalize="characters"
            autocomplete="off"
            spellcheck={false}
            aria-describedby="catch-code-help"
          />
        </label>
        <p id="catch-code-help" class="log-help" aria-live="polite">
          <Show when={form.unread().length}>
            <span>{i18n.format(i18n.dict().log.unread, { parts: form.unread().join(', ') })}</span>
          </Show>
          <CodeWarning fields={form.fields()} />
        </p>
        <Show
          when={describes()}
          fallback={
            <button
              type="button"
              class="button-text catch-describe"
              onClick={() => setDescribes(true)}
            >
              {t().describe}
            </button>
          }
        >
          <ChipGroup
            group="bleeding"
            isOn={c => form.fields().bleeding === c}
            pick={form.bleeding}
          />
          <ChipGroup group="stretch" isOn={c => form.fields().stretch === c} pick={form.stretch} />
          <ChipGroup
            group="modifiers"
            isOn={c => form.fields().modifiers.includes(c)}
            pick={form.modifier}
          >
            <CodeWarning fields={form.fields()} />
          </ChipGroup>
          <ChipGroup
            group="frequency"
            isOn={c => form.fields().frequency === c}
            pick={form.frequency}
          />
        </Show>
      </div>
      <footer class="catch-foot">
        <span
          class="chip-phase log-phase"
          data-phase={ready() ? form.preview().phase : 'none'}
          aria-live="polite"
        >
          {ready()
            ? i18n.format(t().willShow, { code: form.code(), phase: phase(form.preview()) })
            : form.missingStretch()
              ? i18n.dict().log.stretchNeeded
              : t().pick}
        </span>
        <div class="catch-actions">
          <button
            type="button"
            class="button-secondary"
            onClick={() => props.onLeft(sightings.leave([props.date]))}
          >
            {t().leave}
          </button>
          <button type="button" class="button-primary" disabled={!ready()} onClick={save}>
            {props.isLast ? i18n.dict().log.save : t().saveNext}
          </button>
        </div>
      </footer>
    </>
  );
}

/** Goes through the days without a code, the oldest first. Nothing is chosen for the person. */
export function CatchUpSheet(props: { dates: string[] }) {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().catchUp;
  // The days of the start: a day that gets its code stays in the list
  const dates = untrack(() => props.dates);
  const [current, setCurrent] = createSignal<string | null>(dates[0] as string);
  const [logged, setLogged] = createSignal<string[]>([]);
  const [left, setLeft] = createSignal<string[]>([]);
  const undos: (() => void)[] = [];
  const latest = () => numberCycles(data.cycles())[0];
  const wasOpen = untrack(latest)?.peakOpen;
  const confirmedPeak = () => {
    const cycle = latest();
    return wasOpen && cycle && !cycle.peakOpen ? cycle.peakDate : undefined;
  };
  const others = (date: string) =>
    dates.filter(d => d !== date && !logged().includes(d) && !left().includes(d));
  const next = (date: string, undo: () => void) => {
    undos.push(undo);
    const open = others(date);
    setCurrent(open.find(d => d > date) ?? open[0] ?? null);
  };
  const without = (list: string[], date: string) => list.filter(d => d !== date);
  const undoAll = () => {
    for (const undo of undos.reverse()) undo();
  };
  const daysLogged = () => i18n.plural(t().logged, logged().length);
  const close = () => {
    nav.closeCatchUp();
    if (current() && logged().length) nav.showToast(daysLogged(), undoAll);
  };

  return (
    <Dialog labelledBy="catch-title" onClose={close} class="sheet">
      <Show
        when={current()}
        keyed
        fallback={
          <>
            <div class="sheet-body catch-done">
              <span class="catch-check" aria-hidden="true">
                <Icon name="check" size={28} stroke={2.4} />
              </span>
              <h2 id="catch-title" tabindex="-1" ref={el => queueMicrotask(() => el.focus())}>
                {left().length ? t().done : t().allDone}
              </h2>
              <p>
                {[
                  ...(logged().length ? [daysLogged()] : []),
                  ...(left().length ? [i18n.plural(t().left, left().length)] : []),
                ].join(', ')}
              </p>
              <div class="card catch-result">
                <Week
                  days={weekFrom(addDays(getTodayStr(), -WEEK)).map(date =>
                    dayView(data.observations(), data.cycles(), date)
                  )}
                  canOpen={() => false}
                  onOpen={setCurrent}
                />
              </div>
              <Show when={confirmedPeak()}>
                {date => (
                  <div class="catch-peak">
                    <strong>
                      {i18n.format(t().peakConfirmed, {
                        date: i18n.date(date(), { day: 'numeric', month: 'short' }),
                      })}
                    </strong>
                    <span>{t().peakWhy}</span>
                  </div>
                )}
              </Show>
              <Show when={left().length}>
                <p class="catch-note">{t().leftNote}</p>
              </Show>
              <button
                type="button"
                class="card settings-row catch-reminder"
                onClick={() => {
                  nav.closeCatchUp();
                  nav.openSettings('reminders');
                }}
              >
                <Icon name="bell" size={20} />
                <span class="settings-row-label">
                  {t().reminder}
                  <small>{t().reminderHint}</small>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            </div>
            <footer class="catch-foot">
              <button type="button" class="button-primary" onClick={() => nav.closeCatchUp()}>
                {t().close}
              </button>
              <button
                type="button"
                class="button-text"
                onClick={() => {
                  undoAll();
                  nav.closeCatchUp();
                }}
              >
                {t().undoAll}
              </button>
            </footer>
          </>
        }
      >
        {date => (
          <>
            <header class="log-head">
              <button type="button" class="text-button" onClick={close}>
                {i18n.dict().app.close}
              </button>
              <div class="log-title">
                <h2 id="catch-title">{t().title}</h2>
                <span>
                  {i18n.format(t().progress, { n: dates.indexOf(date) + 1, total: dates.length })}
                </span>
              </div>
            </header>
            <Step
              date={date}
              dates={dates}
              isLast={others(date).length === 0}
              onOpen={setCurrent}
              onLogged={undo => {
                setLogged(list => [...without(list, date), date]);
                setLeft(list => without(list, date));
                next(date, undo);
              }}
              onLeft={undo => {
                setLeft(list => [...without(list, date), date]);
                next(date, undo);
              }}
            />
          </>
        )}
      </Show>
    </Dialog>
  );
}
