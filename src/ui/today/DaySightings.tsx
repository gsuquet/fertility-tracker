import { For, Show, createSignal } from 'solid-js';
import { peakMark } from '../../domain/cycleDays';
import { fieldsFromObservation, needsCycleStartChoice } from '../../domain/observationForm';
import { sightingCode, suggestCode } from '../../domain/sightings';
import type { OftenChoice, Suggestion } from '../../domain/sightings';
import { toObservation } from '../../domain/storedObservations';
import { lacksMucusRecord, needsStretch } from '../../domain/stampCalculator';
import { getTodayStr } from '../../utils/dateUtils';
import { haptic } from '../../utils/haptics';
import { useApp } from '../app/context';
import { Stamp } from '../components/Stamp';
import { codeWords, pressed } from '../log/chips';
import { chartWith } from '../model/day';
import type { DayView } from '../model/day';
import './daySightings.css';

/** The day with a suggested code. Its marks, pain and notes stay. */
const dayWith = (day: DayView, { bleeding, stretch, modifiers, frequency }: Suggestion) => ({
  ...fieldsFromObservation(day.obs),
  id: day.obs?.id,
  date: day.date,
  bleeding,
  stretch,
  modifiers,
  frequency,
});

/** Saves a suggested code. The form asks what is missing: a cycle start, or a stretch. */
function useSuggestion() {
  const { i18n, data, nav, sightings } = useApp();
  return (day: DayView, code: Suggestion, message: string) => {
    const next = dayWith(day, code);
    if (needsStretch(next) || needsCycleStartChoice(next, day.date, data.observations())) {
      nav.openLog(day.date, toObservation(next));
      return;
    }
    const unsave = data.saveObservation(next);
    const unsettle = sightings.settle(day.date);
    haptic('success');
    const date = i18n.date(day.date, { day: 'numeric', month: 'short' });
    nav.showToast(i18n.format(message, { date, code: code.code }), () => {
      unsave();
      unsettle();
    });
  };
}

function SightingList(props: { date: string; counted: number[] }) {
  const { i18n, nav, sightings } = useApp();
  const t = () => i18n.dict().sightings;
  return (
    <ul class="sightings">
      <For each={sightings.on(props.date)}>
        {sighting => {
          const counts = () => props.counted.includes(sighting.id);
          const time = () => i18n.time(sighting.time);
          return (
            <li>
              <button
                type="button"
                class={['sighting', { 'sighting-counts': counts() }]}
                aria-label={i18n.format(counts() ? t().editCounted : t().edit, {
                  time: time(),
                  code: sightingCode(sighting),
                })}
                onClick={() => nav.openSighting(props.date, sighting.id)}
              >
                <span>{time()}</span>
                <span class="mono">{sightingCode(sighting)}</span>
                <span>{codeWords(i18n.dict().log.meanings, sighting)}</span>
                <Show when={counts()}>
                  <strong>{t().counted}</strong>
                </Show>
              </button>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

/** Why the app suggests a code. */
function useReason() {
  const { i18n } = useApp();
  return (suggestion: Suggestion) => {
    const { kind, stretch, modifiers, ids } = suggestion;
    const t = i18n.dict().sightings;
    if (lacksMucusRecord(suggestion))
      return `${t.whyBleeding} ${i18n.dict().log.mucusReminder.text}`;
    if (kind !== 'mucus') return kind === 'dry' ? t.whyDry : t.whyBleeding;
    const sign = sightingCode({ bleeding: undefined, stretch, modifiers });
    if (ids.length > 2) return i18n.format(t.whyTimes, { sign, n: ids.length });
    return i18n.format(ids.length === 1 ? t.whyOnce : t.whyTwice, { sign });
  };
}

/** The day card while sightings wait for the code of the day. */
export function SoFar(props: { day: DayView }) {
  const { i18n, data, nav, sightings } = useApp();
  const t = () => i18n.dict().sightings;
  const reason = useReason();
  const saveCode = useSuggestion();
  const [often, setOften] = createSignal<OftenChoice | null>(null);
  const code = () => suggestCode(sightings.on(props.day.date), often()) as Suggestion;
  const shown = () => chartWith(data.observations(), dayWith(props.day, code()))(props.day.date);
  const isToday = () => props.day.date === getTodayStr();
  const choice = (value: OftenChoice) => (
    <button
      type="button"
      class="chip"
      aria-pressed={pressed(code().frequency === value)}
      onClick={() => setOften(value)}
    >
      {i18n.dict().log.labels.frequency[value]}
    </button>
  );
  return (
    <section class="day-card" aria-label={i18n.dict().dayCard.label} data-phase="none">
      <div class="day-card-top">
        <Stamp kind={shown().kind} size={56} peak={peakMark(shown())} decorative />
        <div class="day-card-text" aria-live="polite">
          <span class="sightings-soon">{t().soFar}</span>
          <div class="day-card-code">
            <span class="mono">{code().code}</span>
          </div>
          <span class="day-card-name">{reason(code())}</span>
        </div>
      </div>
      <div class="day-card-bottom sightings-body">
        <SightingList date={props.day.date} counted={code().ids} />
        <Show when={code().asksOften}>
          <fieldset class="sightings-often">
            <legend>{t().often}</legend>
            {choice('X3')}
            {choice('AD')}
          </fieldset>
        </Show>
        <button
          type="button"
          class="button-secondary"
          onClick={() => nav.openSighting(props.day.date)}
        >
          {t().add}
        </button>
        <button
          type="button"
          class="button-primary"
          onClick={() => saveCode(props.day, code(), i18n.dict().dayCard.savedAs)}
        >
          {i18n.format(isToday() ? t().saveToday : t().saveDay, {
            code: code().code,
            date: i18n.date(props.day.date, { day: 'numeric', month: 'short' }),
          })}
        </button>
        <p class="sightings-hint">{t().hint}</p>
      </div>
    </section>
  );
}

/** The sightings of a day that has its code. The saved code changes only when the person says so. */
export function SightingsNote(props: { day: DayView }) {
  const { i18n, sightings } = useApp();
  const t = () => i18n.dict().sightings;
  const reason = useReason();
  const saveCode = useSuggestion();
  const seen = () => sightings.on(props.day.date);
  const code = () => suggestCode(seen());
  const savedCode = () => {
    const { bleeding, stretch, modifiers, frequency } = fieldsFromObservation(props.day.obs);
    return [sightingCode({ bleeding, stretch, modifiers }), frequency].join('');
  };
  const change = () => {
    const next = code();
    return next && next.code !== savedCode() && next.code !== sightings.kept(props.day.date)
      ? next
      : null;
  };
  return (
    <Show when={code()}>
      {suggested => (
        <>
          <Show when={change()}>
            {next => (
              <div class="sightings-change" role="status">
                <strong>{i18n.format(t().nowGive, { code: next().code })}</strong>
                <span>
                  {reason(next())} {t().noAuto}
                </span>
                <div class="day-card-log">
                  <button
                    type="button"
                    class="button-secondary"
                    onClick={() => sightings.settle(props.day.date)}
                  >
                    {i18n.format(t().keep, { code: savedCode() })}
                  </button>
                  <button
                    type="button"
                    class="button-primary"
                    onClick={() => saveCode(props.day, next(), t().changed)}
                  >
                    {i18n.format(t().changeTo, { code: next().code })}
                  </button>
                </div>
              </div>
            )}
          </Show>
          <details class="sightings-from">
            <summary>{i18n.plural(t().from, seen().length)}</summary>
            <SightingList date={props.day.date} counted={suggested().ids} />
          </details>
        </>
      )}
    </Show>
  );
}
