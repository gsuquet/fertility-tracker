import { haptic } from '../../utils/haptics';
import { For, Show, createMemo } from 'solid-js';
import { peakMark } from '../../domain/cycleDays';
import { copyableCode } from '../../domain/observationForm';
import { addDays, getTodayStr } from '../../utils/dateUtils';
import { toObservation } from '../../domain/storedObservations';
import type { Observation } from '../../types/crms';
import { useApp } from '../app/context';
import { Icon } from '../components/Icon';
import { Stamp } from '../components/Stamp';
import { stampName } from '../components/stamp';
import { hasObservationCode, needsStretch } from '../../domain/stampCalculator';
import { guideKeyOf } from '../model/day';
import type { DayView } from '../model/day';
import { SightingsNote, SoFar } from './DaySightings';
import './dayCard.css';

/** The selected day: its stamp, code, notes and marks, and Log or Edit. Both states have one height. */
export function DayCard(props: { day: DayView }) {
  const { i18n, data, nav, sightings } = useApp();
  const t = () => i18n.dict().dayCard;
  const seen = () => (data.readOnly ? [] : sightings.on(props.day.date));
  /** Sightings that wait for the code of the day. */
  const waits = () => seen().length > 0 && !(props.day.obs && hasObservationCode(props.day.obs));
  const isToday = () => props.day.date === getTodayStr();
  const short = (date: string) => i18n.date(date, { day: 'numeric', month: 'short' });
  const name = () =>
    stampName(i18n.dict(), props.day.kind, {
      peak: peakMark(props.day),
      intercourse: props.day.obs?.intercourse,
    });

  const stampText = () => {
    const [stamp] = name().split(',') as [string];
    if (props.day.phase === 'unusual') return i18n.format(t().unusual, { stamp });
    const { count, countsFrom } = props.day;
    if (!countsFrom) return stamp;
    return i18n.format(t().countsFrom, { n: count as number, date: short(countsFrom) });
  };

  const extras = createMemo(() => {
    const obs = props.day.obs;
    if (!obs) return [];
    const list: { tag: string; kind: 'i' | 'pain' | 'note'; text: string }[] = [];
    if (obs.intercourse) list.push({ tag: t().tagI, kind: 'i', text: t().intercourse });
    if (obs.symptoms?.length) {
      const text = obs.symptoms.map(s => t().symptoms[s]).join(', ');
      list.push({ tag: t().tagPain, kind: 'pain', text });
    }
    if (obs.notes) list.push({ tag: t().tagNote, kind: 'note', text: obs.notes });
    if (list.length <= 2) return list;
    const second = list[1] as (typeof list)[number];
    return [
      list[0] as (typeof list)[number],
      { ...second, text: i18n.format(t().more, { text: second.text, n: list.length - 2 }) },
    ];
  });

  const yesterday = createMemo(() => {
    const date = addDays(props.day.date, -1);
    return data.observations().find(o => o.date === date);
  });
  const previous = createMemo(() => {
    const obs = yesterday();
    return obs ? copyableCode(obs) : null;
  });

  const copyPrevious = () => {
    const obs = yesterday() as Observation;
    const copy = {
      date: props.day.date,
      bleeding: obs.bleeding,
      stretch: obs.stretch,
      modifiers: obs.modifiers,
      frequency: obs.frequency,
    };
    if (needsStretch(copy)) {
      nav.openLog(props.day.date, toObservation(copy));
      return;
    }
    const undo = data.saveObservation(copy);
    haptic('success');
    nav.showToast(
      i18n.format(t().savedAs, { date: short(props.day.date), code: previous() as string }),
      undo
    );
  };

  const addIntercourse = () => {
    const undo = data.saveObservation({ ...props.day.obs, intercourse: true });
    haptic('success');
    nav.showToast(i18n.format(t().addedI, { date: short(props.day.date) }), undo);
  };

  return (
    <Show when={!waits()} fallback={<SoFar day={props.day} />}>
      <section class="day-card" aria-label={t().label} data-phase={props.day.phase}>
        <div class="day-card-top">
          <button
            type="button"
            class="day-card-learn"
            aria-label={i18n.format(t().learn, { name: name() })}
            onClick={() => nav.openGuide(guideKeyOf(props.day))}
          >
            <Stamp
              kind={props.day.kind}
              size={56}
              peak={peakMark(props.day)}
              intercourse={props.day.obs?.intercourse}
              decorative
            />
          </button>
          <div class="day-card-text">
            <div class="day-card-code">
              <Show
                when={props.day.obs?.codeString}
                fallback={<span class="day-card-none">{t().noObservation}</span>}
              >
                {code => <span class="mono">{code()}</span>}
              </Show>
            </div>
            <span class="day-card-name">
              {props.day.obs ? stampText() : isToday() ? t().logToday : t().nothingLogged}
            </span>
          </div>
          <Show when={!data.readOnly && props.day.obs}>
            <button
              type="button"
              class="day-card-edit"
              aria-label={t().edit}
              onClick={() => nav.openLog(props.day.date)}
            >
              <Icon name="edit" size={20} stroke={2} />
            </button>
          </Show>
        </div>
        <Show when={!data.readOnly}>
          <div class="day-card-bottom">
            <Show
              when={props.day.obs}
              fallback={
                <>
                  <div class="day-card-log">
                    <button
                      type="button"
                      class="button-primary"
                      onClick={() => nav.openLog(props.day.date)}
                    >
                      {isToday()
                        ? t().logTodayButton
                        : i18n.format(t().logDay, { date: short(props.day.date) })}
                    </button>
                    <button
                      type="button"
                      class="button-secondary"
                      onClick={() => nav.openSighting(props.day.date)}
                    >
                      {i18n.dict().sightings.add}
                    </button>
                  </div>
                  <Show
                    when={previous()}
                    fallback={
                      <button
                        type="button"
                        class="button-text"
                        onClick={() => nav.openLog(props.day.date)}
                      >
                        {t().pickCode}
                      </button>
                    }
                  >
                    {code => (
                      <button type="button" class="button-text" onClick={copyPrevious}>
                        {t().sameAsYesterday} <span class="mono">{code()}</span>
                      </button>
                    )}
                  </Show>
                </>
              }
            >
              {obs => (
                <>
                  <For each={extras()}>
                    {extra => (
                      <div class="day-card-extra">
                        <span class={['tag', `tag-${extra.kind}`]}>{extra.tag}</span>
                        <span>{extra.text}</span>
                      </div>
                    )}
                  </For>
                  <SightingsNote day={props.day} />
                  <Show when={extras().length === 0 && seen().length === 0}>
                    <div class="day-card-extra day-card-muted">{t().noExtras}</div>
                  </Show>
                  <Show when={extras().length < 2 || seen().length}>
                    <div class="day-card-adds">
                      <button
                        type="button"
                        class="chip-add"
                        onClick={() => nav.openSighting(props.day.date)}
                      >
                        {i18n.dict().sightings.addMore}
                      </button>
                      <Show when={!obs().intercourse}>
                        <button type="button" class="chip-add" onClick={addIntercourse}>
                          {t().addI}
                        </button>
                      </Show>
                      <button
                        type="button"
                        class="chip-add"
                        onClick={() => nav.openLog(props.day.date)}
                      >
                        {t().addNote}
                      </button>
                      <button
                        type="button"
                        class="chip-add"
                        onClick={() => nav.openLog(props.day.date)}
                      >
                        {t().addPain}
                      </button>
                    </div>
                  </Show>
                </>
              )}
            </Show>
          </div>
        </Show>
      </section>
    </Show>
  );
}
