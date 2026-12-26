import { haptic } from '../../utils/haptics';
import { For, Show, createSignal, onSettled } from 'solid-js';
import { peakMark } from '../../domain/cycleDays';
import { BLEEDING_CODES, FREQUENCY_CODES, STRETCH_CODES, SYMPTOM_CODES } from '../../types/crms';
import type { Observation } from '../../types/crms';
import { useApp } from '../app/context';
import { Confirm, Dialog } from '../components/Dialog';
import { Stamp } from '../components/Stamp';
import { stampName } from '../components/stamp';
import { guideKeyOf } from '../model/day';
import { keepLogDraft } from '../state/logDraft';
import { createLogForm } from './logForm';
import './logSheet.css';

const MODIFIERS = ['C', 'K', 'C/K', 'L', 'G', 'P', 'Y', 'B'] as const;

const on = (value: boolean) => (value ? 'true' : 'false');

type Group = 'bleeding' | 'stretch' | 'modifiers' | 'frequency' | 'symptoms';

/** The form of one day: the code typed or picked, then the details, the marks and the notes. */
export function LogSheet(props: { date: string }) {
  const { i18n, data, nav, lock } = useApp();
  const t = () => i18n.dict().log;
  const form = createLogForm(() => props.date, data);
  const [asking, setAsking] = createSignal<'delete' | 'discard' | null>(null);
  const [startError, setStartError] = createSignal(false);
  const long = () => i18n.date(props.date, { weekday: 'short', day: 'numeric', month: 'short' });
  const short = () => i18n.date(props.date, { day: 'numeric', month: 'short' });
  const preview = () => form.preview();

  const close = () => (form.dirty() ? setAsking('discard') : nav.closeLog());
  const save = () => {
    if (form.missingCycleStart()) {
      setStartError(true);
      document.getElementById('cycle-start')?.focus();
      return;
    }
    const undo = form.save();
    haptic('success');
    nav.closeLog();
    nav.select(props.date);
    nav.showToast(i18n.format(t().saved, { date: short() }), undo);
  };
  const remove = () => {
    const undo = data.deleteObservation((form.saved() as Observation).id);
    nav.closeLog();
    nav.showToast(i18n.format(t().deleted, { date: short() }), undo);
  };

  onSettled(() => {
    const draft = nav.logDraft();
    if (draft) form.open(draft);
    return lock.onLock(() => {
      if (form.dirty()) keepLogDraft(form.draft());
    });
  });

  onSettled(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !asking()) {
        event.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const phaseText = () => {
    const day = preview();
    return day.phase === 'count'
      ? i18n.format(i18n.dict().today.phases.count, { n: day.count as number })
      : i18n.dict().today.phases[day.phase];
  };

  const decoded = () => {
    const f = form.fields();
    const m = t().meanings;
    return [
      ...(f.bleeding ? [{ code: f.bleeding, text: m.bleeding[f.bleeding] }] : []),
      ...(f.stretch ? [{ code: f.stretch, text: m.stretch[f.stretch] }] : []),
      ...f.modifiers.map(code => ({ code, text: m.modifiers[code] })),
      ...(f.frequency ? [{ code: f.frequency, text: m.frequency[f.frequency] }] : []),
      ...(f.intercourse ? [{ code: 'I', text: m.I }] : []),
      ...f.symptoms.map(code => ({ code, text: m.symptoms[code] })),
      ...(f.isManualPeak ? [{ code: 'P', text: m.P }] : []),
    ];
  };

  const chips = <C extends string>(
    group: Group,
    codes: readonly C[],
    isOn: (code: C) => boolean,
    pick: (code: C) => void
  ) => (
    <div class={`chips chips-${group}`}>
      <For each={codes}>
        {code => {
          const label = () => (t().labels[group] as Record<string, string>)[code] as string;
          const meaning = () => (t().meanings[group] as Record<string, string>)[code] as string;
          return (
            <button
              type="button"
              class="chip"
              aria-pressed={on(isOn(code))}
              aria-label={i18n.format(t().chip, { code, label: label(), meaning: meaning() })}
              onClick={() => {
                haptic('light');
                pick(code);
              }}
            >
              <span class="mono">{code}</span>
              <span>{label()}</span>
            </button>
          );
        }}
      </For>
    </div>
  );

  const fieldset = (group: Group, body: () => unknown, extra?: () => unknown) => (
    <fieldset class="log-group">
      <legend>{t().groups[group].title}</legend>
      <p>{t().groups[group].hint}</p>
      {body() as never}
      {extra?.() as never}
    </fieldset>
  );

  return (
    <>
      <Dialog labelledBy="log-title" onClose={close} class="sheet">
        <header class="log-head">
          <button type="button" class="text-button" onClick={close}>
            {i18n.dict().app.cancel}
          </button>
          <div class="log-title">
            <h2 id="log-title">
              {i18n.format(form.saved() ? t().editTitle : t().logTitle, { date: long() })}
            </h2>
            <Show when={preview().cycle}>
              {cycle => (
                <span>
                  {i18n.format(t().cycleDay, {
                    n: cycle().number,
                    day: preview().cycleDay as number,
                  })}
                </span>
              )}
            </Show>
          </div>
          <button type="button" class="button-primary" onClick={save}>
            {t().save}
          </button>
        </header>
        <div class="sheet-body">
          <section class="card log-preview">
            <div class="log-preview-top">
              <button
                type="button"
                class="log-learn"
                aria-label={i18n.format(i18n.dict().dayCard.learn, {
                  name: stampName(i18n.dict(), preview().kind, {
                    peak: peakMark(preview()),
                    intercourse: preview().obs?.intercourse,
                  }),
                })}
                onClick={() => nav.openGuide(guideKeyOf(preview()))}
              >
                <Stamp
                  kind={preview().kind}
                  size={46}
                  peak={peakMark(preview())}
                  intercourse={preview().obs?.intercourse}
                  decorative
                />
              </button>
              <div class="log-preview-text" aria-live="polite">
                <span class="chip-phase log-phase" data-phase={preview().phase}>
                  {i18n.format(t().willShow, { phase: phaseText() })}
                </span>
                <span class="mono log-code">{form.code() || t().noCode}</span>
                <span class="log-line">
                  {form.code()
                    ? stampName(i18n.dict(), preview().kind, { peak: peakMark(preview()) })
                    : t().choose}
                </span>
              </div>
            </div>
            <Show when={decoded().length}>
              <ul class="log-decoded">
                <For each={decoded()}>
                  {item => (
                    <li>
                      <span class="mono">{item.code}</span>
                      <span>{item.text}</span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <label class="log-code-field">
              {t().typeCode}
              <input
                class="mono"
                value={form.text() || undefined}
                onInput={event => form.type(event.currentTarget.value)}
                placeholder={t().placeholder}
                autocapitalize="characters"
                autocomplete="off"
                spellcheck={false}
                aria-describedby="log-code-help"
              />
            </label>
            <p id="log-code-help" class="log-help" aria-live="polite">
              <Show when={form.readAs() !== null}>
                <span>
                  {form.code() ? i18n.format(t().readAs, { code: form.code() }) : t().notRecognised}
                </span>
              </Show>
              <Show when={form.code() && form.unread().length}>
                <span>{i18n.format(t().unread, { parts: form.unread().join(', ') })}</span>
              </Show>
            </p>
            <Show when={form.picks().length}>
              <div class="log-picks">
                <span>{t().picks}</span>
                <div class="log-picks-row">
                  <For each={form.picks()}>
                    {pick => {
                      const label = () =>
                        pick.count === null
                          ? t().pickYesterday
                          : i18n.plural(t().pickTimes, pick.count);
                      return (
                        <button
                          type="button"
                          class="log-pick"
                          aria-label={i18n.format(t().pickLabel, {
                            code: pick.code,
                            label: label(),
                          })}
                          onClick={() => form.pick(pick.fields)}
                        >
                          <Stamp kind={form.stampOf(pick.fields)} size={26} decorative />
                          <span>
                            <span class="mono">{pick.code}</span>
                            <small>{label()}</small>
                          </span>
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>
            </Show>
          </section>
          <div class="log-divider">
            <span>{t().describe}</span>
          </div>
          {fieldset(
            'bleeding',
            () =>
              chips('bleeding', BLEEDING_CODES, c => form.fields().bleeding === c, form.bleeding),
            () => (
              <Show when={form.asksCycleStart()}>
                <fieldset
                  id="cycle-start"
                  class="log-start"
                  tabindex="-1"
                  aria-labelledby="cycle-start-question"
                >
                  <strong id="cycle-start-question">{t().start.question}</strong>
                  <span>{t().start.help}</span>
                  <div class="log-start-choice">
                    <button
                      type="button"
                      class="chip"
                      aria-pressed={on(form.fields().isCycleStart === true)}
                      onClick={() => form.cycleStart(true)}
                    >
                      {t().start.yes}
                    </button>
                    <button
                      type="button"
                      class="chip"
                      aria-pressed={on(form.fields().isCycleStart === false)}
                      onClick={() => form.cycleStart(false)}
                    >
                      {t().start.no}
                    </button>
                  </div>
                  <Show when={startError() && form.missingCycleStart()}>
                    <span class="log-error" role="alert">
                      {t().start.required}
                    </span>
                  </Show>
                </fieldset>
              </Show>
            )
          )}
          {fieldset('stretch', () =>
            chips('stretch', STRETCH_CODES, c => form.fields().stretch === c, form.stretch)
          )}
          {fieldset('modifiers', () =>
            chips('modifiers', MODIFIERS, c => form.fields().modifiers.includes(c), form.modifier)
          )}
          {fieldset('frequency', () =>
            chips('frequency', FREQUENCY_CODES, c => form.fields().frequency === c, form.frequency)
          )}
          <div class="card log-switches">
            <button
              type="button"
              class="switch"
              role="switch"
              aria-checked={on(form.fields().intercourse)}
              onClick={form.intercourse}
            >
              <span class="switch-text">
                {t().intercourse}
                <small>{t().intercourseHelp}</small>
              </span>
              <span class="switch-track" />
            </button>
            <button
              type="button"
              class="switch"
              role="switch"
              aria-checked={on(form.fields().isManualPeak)}
              onClick={form.peak}
            >
              <span class="switch-text">
                {t().peak}
                <small>{t().peakHelp}</small>
              </span>
              <span class="switch-track" />
            </button>
          </div>
          {fieldset('symptoms', () =>
            chips('symptoms', SYMPTOM_CODES, c => form.fields().symptoms.includes(c), form.symptom)
          )}
          <label class="log-notes">
            {t().notes}
            <textarea
              rows="3"
              value={form.fields().notes || undefined}
              placeholder={t().notesPlaceholder}
              onInput={event => form.notes(event.currentTarget.value)}
            />
          </label>
          <Show when={form.saved()}>
            <button type="button" class="log-delete" onClick={() => setAsking('delete')}>
              {t().delete}
            </button>
          </Show>
        </div>
      </Dialog>
      <Show when={asking() === 'discard'}>
        <Confirm
          title={t().discardTitle}
          body={i18n.format(t().discardBody, { date: long() })}
          ok={t().discardOk}
          cancel={t().keep}
          danger
          onOk={() => nav.closeLog()}
          onCancel={() => setAsking(null)}
        />
      </Show>
      <Show when={asking() === 'delete'}>
        <Confirm
          title={t().deleteTitle}
          body={i18n.format(t().deleteBody, { date: long() })}
          ok={t().deleteOk}
          cancel={i18n.dict().app.cancel}
          danger
          onOk={remove}
          onCancel={() => setAsking(null)}
        />
      </Show>
    </>
  );
}
