import type { JSX } from '@solidjs/web';
import { For, Show, createSignal } from 'solid-js';
import { cleanDeviceName } from '../../domain/vault/deviceName';
import { failureOf } from '../../utils/syncFailure';
import { qrMatrix } from '../../utils/qrMatrix';
import { useApp } from '../app/context';
import { Dialog } from '../components/Dialog';
import './sync.css';

/** The time between two checks of an invitation on the relay. Tests make it short. */
export const invitePoll = { ms: 3_000 };

/** True for a failure that the next check can repair: no connection, or no relay yet. */
export const isTemporary = (error: unknown) => {
  const failure = failureOf(error);
  return failure === 'noConnection' || failure === 'unavailable';
};

/** The 6-digit code in two groups of 3. */
export const codeText = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const newId = () => `sync-${Math.random().toString(36).slice(2)}`;

/** The light modules around the code, as the standard asks. */
const QUIET_ZONE = 4;

export function QrCode(props: { text: string; label: string }) {
  const modules = () => qrMatrix(props.text) as boolean[][];
  const size = () => modules().length + QUIET_ZONE * 2;
  const path = () =>
    modules()
      .flatMap((row, y) =>
        row.map((dark, x) => (dark ? `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z` : ''))
      )
      .join('');
  return (
    <svg
      class="sync-qr"
      viewBox={`0 0 ${size()} ${size()}`}
      role="img"
      aria-label={props.label}
      shape-rendering="crispEdges"
    >
      <rect class="sync-qr-light" width={size()} height={size()} />
      <path class="sync-qr-dark" d={path()} />
    </svg>
  );
}

export interface StepAction {
  label: string;
  onClick: () => void;
  primary?: boolean;
}

/** The frame of the dialogs of the sync: a title, a status read aloud, an alert, buttons. */
export function StepDialog(props: {
  title: string;
  status?: string;
  alert?: string | null;
  actions: StepAction[];
  /** Escape and the backdrop. Null while a step must not stop. */
  onClose: (() => void) | null;
  children?: JSX.Element;
}) {
  const id = newId();
  return (
    <Dialog labelledBy={id} onClose={() => props.onClose?.()} class="confirm sync-dialog">
      <h2 id={id}>{props.title}</h2>
      <Show when={props.status}>
        <p role="status">{props.status}</p>
      </Show>
      {props.children}
      <Show when={props.alert}>
        <p class="sync-alert" role="alert">
          {props.alert}
        </p>
      </Show>
      <div class="confirm-actions">
        <For each={props.actions}>
          {action => (
            <button
              type="button"
              class={action.primary ? 'button-primary' : 'button-secondary'}
              onClick={() => action.onClick()}
            >
              {action.label}
            </button>
          )}
        </For>
      </div>
    </Dialog>
  );
}

/** Copies a text, and tells when it worked. */
export function useCopy() {
  const [copied, setCopied] = createSignal(false);
  return {
    copied,
    copy: (text: string) =>
      void navigator.clipboard.writeText(text).then(
        () => setCopied(true),
        () => setCopied(false)
      ),
  };
}

/** A new recovery code. Only I wrote it down closes it. */
export function RecoveryCodeDialog(props: { code: string; onDone: () => void }) {
  const { i18n } = useApp();
  const s = () => i18n.dict().sync;
  const { copied, copy } = useCopy();
  return (
    <StepDialog
      title={s().codeTitle}
      status={s().codeNote}
      onClose={null}
      actions={[
        { label: copied() ? s().copied : s().copy, onClick: () => copy(props.code) },
        { label: s().wroteItDown, onClick: props.onDone, primary: true },
      ]}
    >
      <p class="sync-code">{props.code}</p>
    </StepDialog>
  );
}

/** A text field with its label, and an error under it. */
export function Field(props: {
  label: string;
  name: string;
  error?: string | null;
  code?: boolean;
  onInput?: () => void;
}) {
  const id = newId();
  return (
    <div class="settings-field">
      <label for={`${id}-input`}>{props.label}</label>
      <input
        id={`${id}-input`}
        type="text"
        name={props.name}
        class={{ 'sync-code-input': props.code }}
        autocomplete="off"
        spellcheck={false}
        aria-invalid={props.error ? 'true' : 'false'}
        aria-describedby={props.error ? id : undefined}
        onInput={() => props.onInput?.()}
      />
      <Show when={props.error}>
        <span id={id} class="sync-alert" role="alert">
          {props.error}
        </span>
      </Show>
    </div>
  );
}

/**
 * Asks for a text and, for a recovery code or a new chart, the name of this device. The parent
 * closes the dialog when the action worked.
 */
export function EntryDialog(props: {
  title: string;
  note: string;
  /** The label of the text, or none to ask only the name. */
  label?: string;
  action: string;
  withName: boolean;
  working: boolean;
  error: string | null;
  onSubmit: (text: string, name: string) => void;
  onCancel: () => void;
}) {
  const { i18n } = useApp();
  const s = () => i18n.dict().sync;
  const [nameInvalid, setNameInvalid] = createSignal(false);
  const cancel = () => {
    if (!props.working) props.onCancel();
  };
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (props.working) return;
    const form = event.currentTarget as HTMLFormElement;
    const value = (name: string) =>
      (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '';
    const name = props.withName ? cleanDeviceName(value('name')) : '';
    if (name === null) setNameInvalid(true);
    else props.onSubmit(value('text'), name);
  };
  const id = newId();
  return (
    <Dialog labelledBy={id} onClose={cancel} class="confirm sync-dialog">
      <form onSubmit={submit} novalidate>
        <h2 id={id}>{props.title}</h2>
        <p>{props.note}</p>
        <Show when={props.label}>{label => <Field label={label()} name="text" code />}</Show>
        <Show when={props.withName}>
          <Field
            label={s().nameLabel}
            name="name"
            error={nameInvalid() ? s().nameInvalid : null}
            onInput={() => setNameInvalid(false)}
          />
        </Show>
        <Show when={props.error}>
          <p class="sync-alert" role="alert">
            {props.error}
          </p>
        </Show>
        <div class="confirm-actions">
          <button type="button" class="button-secondary" disabled={props.working} onClick={cancel}>
            {i18n.dict().app.cancel}
          </button>
          <button type="submit" class="button-primary" disabled={props.working}>
            {props.working ? s().working : props.action}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
