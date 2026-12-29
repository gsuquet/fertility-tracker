import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { codeConflictOf } from '../../domain/codeConflict';
import {
  BLEEDING_CODES,
  FREQUENCY_CODES,
  MODIFIER_CODES,
  STRETCH_CODES,
  SYMPTOM_CODES,
} from '../../types/crms';
import type { MucusModifier } from '../../types/crms';
import { haptic } from '../../utils/haptics';
import { useApp } from '../app/context';
import type { Dictionary } from '../i18n/i18n';
import type { LogForm } from './logForm';

/** The codes of each part of a code, in the order of the form. */
export const CODES = {
  bleeding: BLEEDING_CODES,
  stretch: STRETCH_CODES,
  modifiers: MODIFIER_CODES,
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

/** The code as text. */
export function CodeField(props: { form: LogForm; label: string; describedBy: string }) {
  const { i18n } = useApp();
  return (
    <label class="log-code-field">
      {props.label}
      <input
        class="mono"
        value={props.form.text() || undefined}
        onInput={event => props.form.type(event.currentTarget.value)}
        placeholder={i18n.dict().log.placeholder}
        autocapitalize="characters"
        autocomplete="off"
        spellcheck={false}
        aria-describedby={props.describedBy}
      />
    </label>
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

/** Tells that the parts of the code contradict each other. The code can still be saved. */
export function CodeWarning(props: { fields: Parameters<typeof codeConflictOf>[0] }) {
  const { i18n } = useApp();
  const text = () => {
    const t = i18n.dict().log;
    const conflict = codeConflictOf(props.fields);
    if (!conflict) return null;
    return conflict.kind === 'dry'
      ? i18n.format(t.dryConflict, { codes: conflict.appearance })
      : i18n.format(t.lubricationConflict, {
          stretch: conflict.stretch,
          instead: conflict.instead,
        });
  };
  return (
    <Show when={text()}>
      <span class="log-warning">{text()}</span>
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
