import { For, Match, Show, Switch } from 'solid-js';
import { getTodayStr } from '../../utils/dateUtils';
import { haptic } from '../../utils/haptics';
import { useApp } from '../app/context';
import { Stamp } from '../components/Stamp';
import { pressed } from './chips';
import type { LogForm } from './logForm';

/**
 * What the bleeding of the day is. It asks for the period on the first day of a bleeding, and each
 * day while an unusual bleeding goes on. Inside a period, a switch marks an unusual day.
 */
export function BleedingQuestion(props: { form: LogForm; error: boolean }) {
  const { i18n } = useApp();
  const t = () => i18n.dict().log.start;
  const isStart = () => props.form.fields().isCycleStart;
  const choice = (value: boolean, title: string, text: string) => (
    <button
      type="button"
      class="log-start-choice"
      aria-pressed={pressed(isStart() === value)}
      onClick={() => {
        haptic('light');
        props.form.cycleStart(value);
      }}
    >
      <strong>{title}</strong>
      <small>{text}</small>
    </button>
  );
  const question = (words: { question: string; help: string; yes: string; noHint: string }) => (
    <fieldset
      id="cycle-start"
      class="card log-start"
      tabindex="-1"
      aria-labelledby="cycle-start-question"
    >
      <strong id="cycle-start-question">{words.question}</strong>
      <span>{words.help}</span>
      {choice(true, words.yes, t().yesHint)}
      {choice(false, t().no, words.noHint)}
      <Show when={props.error && props.form.missingCycleStart()}>
        <span class="log-error" role="alert">
          {t().required}
        </span>
      </Show>
    </fieldset>
  );
  return (
    <>
      <Switch>
        <Match when={props.form.bleedingQuestion() === 'period'}>{question(t().period)}</Match>
        <Match when={props.form.bleedingQuestion() === 'started'}>{question(t().started)}</Match>
        <Match when={props.form.bleedingQuestion() === 'inPeriod'}>
          <div class="card log-switches">
            <button
              type="button"
              class="switch"
              role="switch"
              aria-checked={pressed(isStart() === false)}
              onClick={() => props.form.cycleStart(isStart() === false ? undefined : false)}
            >
              <span class="switch-text">
                {t().unusual}
                <small>{t().unusualHint}</small>
              </span>
              <span class="switch-track" />
            </button>
          </div>
        </Match>
      </Switch>
      <Show when={props.form.isUnusual()}>
        <section class="card log-after" aria-labelledby="log-after-title">
          <strong id="log-after-title">{t().after}</strong>
          <ol>
            <For each={props.form.withDaysAfter()}>
              {day => (
                <li>
                  <Stamp kind={day.kind} size={36} />
                  <small>
                    {day.date === getTodayStr()
                      ? i18n.dict().app.tabs.today
                      : i18n.date(day.date, { weekday: 'short', day: 'numeric' })}
                  </small>
                </li>
              )}
            </For>
          </ol>
          <span>{t().afterNote}</span>
          <span>{t().tell}</span>
        </section>
      </Show>
    </>
  );
}
