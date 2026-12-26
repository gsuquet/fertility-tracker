import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { getDaysDifference, getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';

/** A titled list of rows, with a note under it. */
export function Group(props: { title: string; note?: string; children: JSX.Element }) {
  return (
    <section class="settings-group">
      <h2>{props.title}</h2>
      <div class="card settings-box">{props.children}</div>
      <Show when={props.note}>
        <p class="settings-note">{props.note}</p>
      </Show>
    </section>
  );
}

/** A row that opens a page or runs an action. */
export function Row(props: {
  icon: IconName;
  label: string;
  value?: string | undefined;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" class="settings-row" onClick={() => props.onClick()}>
      <span class="settings-row-icon" aria-hidden="true">
        <Icon name={props.icon} size={18} stroke={1.8} />
      </span>
      <span class="settings-row-label">
        {props.label}
        <Show when={props.hint}>
          <small>{props.hint}</small>
        </Show>
      </span>
      <Show when={props.value}>
        <span class="settings-row-value">{props.value}</span>
      </Show>
      <Icon name="chevron" size={16} />
    </button>
  );
}

/** One choice among a few, as radio buttons. */
export function Choices<T extends string>(props: {
  name: string;
  label: string;
  options: readonly { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset class="card settings-box settings-choices">
      <legend class="sr">{props.label}</legend>
      <For each={props.options}>
        {option => (
          <label class="settings-choice">
            <input
              type="radio"
              name={props.name}
              value={option.value}
              checked={props.value === option.value}
              onChange={() => props.onChange(option.value)}
            />
            <span>
              {option.label}
              <Show when={option.hint}>
                <small>{option.hint}</small>
              </Show>
            </span>
          </label>
        )}
      </For>
    </fieldset>
  );
}

/** A switch with a label and a line under it. */
export function Toggle(props: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      class="switch"
      role="switch"
      aria-checked={props.checked ? 'true' : 'false'}
      onClick={() => props.onChange(!props.checked)}
    >
      <span class="switch-text">
        {props.label}
        <Show when={props.hint}>
          <small>{props.hint}</small>
        </Show>
      </span>
      <span class="switch-track" />
    </button>
  );
}

/** How long ago a date was, in words. */
export function useAgo() {
  const { i18n } = useApp();
  return (date: string) => {
    const days = getDaysDifference(date, getTodayStr());
    const w = i18n.dict().settings.when;
    if (days <= 0) return w.today;
    if (days === 1) return w.yesterday;
    return i18n.format(w.days, { n: days });
  };
}
