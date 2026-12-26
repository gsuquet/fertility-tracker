import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { BLEEDING_CODES, FREQUENCY_CODES, STRETCH_CODES, SYMPTOM_CODES } from '../../types/crms';
import type { MucusModifier } from '../../types/crms';
import { haptic } from '../../utils/haptics';
import { useApp } from '../app/context';
import type { Dictionary } from '../i18n/i18n';
import type { LogForm } from './logForm';

/** The appearance codes in the order of the form, which is their order in a code. */
export const MODIFIERS = [
  'C',
  'K',
  'C/K',
  'L',
  'G',
  'P',
  'Y',
  'B',
  'R',
] as const satisfies readonly MucusModifier[];

const CODES = {
  bleeding: BLEEDING_CODES,
  stretch: STRETCH_CODES,
  modifiers: MODIFIERS,
  frequency: FREQUENCY_CODES,
  symptoms: SYMPTOM_CODES,
} as const;

type Group = keyof typeof CODES;
type CodeOf<G extends Group> = (typeof CODES)[G][number];

export const pressed = (value: boolean) => (value ? 'true' : 'false');

/** The chips of one part of a code, with a title and a hint. */
export function ChipGroup<G extends Group>(props: {
  group: G;
  /** Instead of the hint of the day form. */
  hint?: string;
  isOn: (code: CodeOf<G>) => boolean;
  pick: (code: CodeOf<G>) => void;
  children?: JSX.Element;
}) {
  const { i18n } = useApp();
  const t = () => i18n.dict().log;
  const words = () => t().groups[props.group] as { title: string; hint: string };
  return (
    <fieldset class="log-group" id={`log-${props.group}`} tabindex="-1">
      <legend>{words().title}</legend>
      <p>{props.hint ?? words().hint}</p>
      <div class={`chips chips-${props.group}`}>
        <For each={CODES[props.group] as readonly CodeOf<G>[]}>
          {code => {
            const label = () => (t().labels[props.group] as Record<string, string>)[code] as string;
            const meaning = () =>
              (t().meanings[props.group] as Record<string, string>)[code] as string;
            return (
              <button
                type="button"
                class="chip"
                aria-pressed={pressed(props.isOn(code))}
                aria-label={i18n.format(t().chip, { code, label: label(), meaning: meaning() })}
                onClick={() => {
                  haptic('light');
                  props.pick(code);
                }}
              >
                <span class="mono">{code}</span>
                <span>{label()}</span>
              </button>
            );
          }}
        </For>
      </div>
      {props.children}
    </fieldset>
  );
}

/** Tells that the appearance alone is not a code. */
export function StretchNeeded(props: { when: boolean }) {
  const { i18n } = useApp();
  return (
    <Show when={props.when}>
      <span class="log-error" role="alert">
        {i18n.dict().log.stretchNeeded}
      </span>
    </Show>
  );
}

/** Asks if the first day of a bleeding starts a new cycle. */
export function CycleStartQuestion(props: { form: LogForm; error: boolean }) {
  const { i18n } = useApp();
  const t = () => i18n.dict().log.start;
  const choice = (value: boolean, text: string) => (
    <button
      type="button"
      class="chip"
      aria-pressed={pressed(props.form.fields().isCycleStart === value)}
      onClick={() => props.form.cycleStart(value)}
    >
      {text}
    </button>
  );
  return (
    <Show when={props.form.asksCycleStart()}>
      <fieldset
        id="cycle-start"
        class="log-start"
        tabindex="-1"
        aria-labelledby="cycle-start-question"
      >
        <strong id="cycle-start-question">{t().question}</strong>
        <span>{t().help}</span>
        <div class="log-start-choice">
          {choice(true, t().yes)}
          {choice(false, t().no)}
        </div>
        <Show when={props.error && props.form.missingCycleStart()}>
          <span class="log-error" role="alert">
            {t().required}
          </span>
        </Show>
      </fieldset>
    </Show>
  );
}

type Meanings = Dictionary['log']['meanings'];

/** A code in words, for example "stretches 2.5 cm or more, clear". */
export const codeWords = (
  meanings: Meanings,
  fields: {
    bleeding?: CodeOf<'bleeding'> | undefined;
    stretch?: CodeOf<'stretch'> | undefined;
    modifiers: MucusModifier[];
    frequency?: CodeOf<'frequency'> | undefined;
  }
): string =>
  [
    fields.bleeding && meanings.bleeding[fields.bleeding],
    fields.stretch && meanings.stretch[fields.stretch],
    ...fields.modifiers.map(code => meanings.modifiers[code]),
    fields.frequency && meanings.frequency[fields.frequency],
  ]
    .filter(Boolean)
    .join(', ');
