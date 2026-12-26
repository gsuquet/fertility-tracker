import { Show, createSignal, untrack } from 'solid-js';
import { sightingCode } from '../../domain/sightings';
import type { Sighting } from '../../domain/sightings';
import { hasObservationCode, needsStretch } from '../../domain/stampCalculator';
import { haptic } from '../../utils/haptics';
import { getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { Dialog } from '../components/Dialog';
import { ChipGroup, CodeWarning, MODIFIERS, StretchNeeded, codeWords } from './chips';
import './logSheet.css';
import './sightingSheet.css';

const nowTime = () => {
  const now = new Date();
  return [now.getHours(), now.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
};

type Sign = Omit<Sighting, 'id' | 'time'>;

/** One sighting of a day: when, and what was seen. The app counts how often. */
export function SightingSheet(props: { date: string; id: number | null }) {
  const { i18n, nav, sightings } = useApp();
  const t = () => i18n.dict().sightings;
  // The day at the start: a change of the stored sightings does not touch the form
  const { saved, last, start } = untrack(() => {
    const seen = sightings.on(props.date);
    const saved = seen.find(s => s.id === props.id);
    return {
      saved,
      last: saved ? undefined : seen.at(-1),
      start: saved?.time ?? (props.date === getTodayStr() ? nowTime() : '12:00'),
    };
  });
  const [time, setTime] = createSignal(start);
  const [sign, setSign] = createSignal<Sign>(saved ?? { modifiers: [] });
  const ready = () => hasObservationCode(sign()) && !needsStretch(sign());
  const change = (patch: Partial<Sign>) => setSign(current => ({ ...current, ...patch }));

  const save = () => {
    const { bleeding, stretch, modifiers } = sign();
    const stored = sightings.put(
      props.date,
      { time: time(), bleeding, stretch, modifiers },
      props.id
    );
    haptic('success');
    nav.closeSighting();
    if (!stored) nav.showToast(t().notStored);
  };
  const remove = (id: number) => {
    const undo = sightings.remove(props.date, id);
    nav.closeSighting();
    nav.showToast(t().removed, undo);
  };

  return (
    <Dialog labelledBy="sighting-title" onClose={() => nav.closeSighting()} class="sheet">
      <header class="log-head">
        <button type="button" class="text-button" onClick={() => nav.closeSighting()}>
          {i18n.dict().app.cancel}
        </button>
        <div class="log-title">
          <h2 id="sighting-title">{saved ? t().change : t().add}</h2>
          <span>{i18n.date(props.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
        </div>
        <button type="button" class="button-primary" disabled={!ready()} onClick={save}>
          {saved ? i18n.dict().log.save : t().save}
        </button>
      </header>
      <div class="sheet-body">
        <section class="card sighting-now">
          <div aria-live="polite">
            <span class="mono log-code">{sightingCode(sign()) || i18n.dict().log.noCode}</span>
            <span class="log-line">
              {codeWords(i18n.dict().log.meanings, sign()) || t().choose}
            </span>
            <CodeWarning fields={sign()} />
          </div>
          <label class="log-code-field">
            {t().seenAt}
            <input
              type="time"
              ref={el => {
                el.value = start;
              }}
              onInput={event => {
                // An empty field keeps the last valid time
                if (event.currentTarget.value) setTime(event.currentTarget.value);
              }}
            />
          </label>
        </section>
        <Show when={last}>
          {previous => (
            <button
              type="button"
              class="button-secondary sighting-again"
              onClick={() => setSign(previous())}
            >
              {i18n.format(t().sameAs, { time: i18n.time(previous().time) })}{' '}
              <span class="mono">{sightingCode(previous())}</span>
            </button>
          )}
        </Show>
        <ChipGroup
          group="stretch"
          hint={t().stretchHint}
          isOn={code => sign().stretch === code}
          pick={code => change({ stretch: sign().stretch === code ? undefined : code })}
        >
          <StretchNeeded when={needsStretch(sign())} />
        </ChipGroup>
        <ChipGroup
          group="modifiers"
          isOn={code => sign().modifiers.includes(code)}
          pick={code =>
            change({
              modifiers: MODIFIERS.filter(m => sign().modifiers.includes(m) !== (m === code)),
            })
          }
        >
          <CodeWarning fields={sign()} />
        </ChipGroup>
        <ChipGroup
          group="bleeding"
          hint={t().bleedingHint}
          isOn={code => sign().bleeding === code}
          pick={code => change({ bleeding: sign().bleeding === code ? undefined : code })}
        />
        <p class="sighting-note">{t().counts}</p>
        <Show when={saved}>
          {sighting => (
            <button type="button" class="log-delete" onClick={() => remove(sighting().id)}>
              {t().remove}
            </button>
          )}
        </Show>
      </div>
    </Dialog>
  );
}
