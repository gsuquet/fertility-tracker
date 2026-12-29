import type { JSX } from '@solidjs/web';
import { onSettled } from 'solid-js';
import { useApp } from '../app/context';
import { useLayer } from '../state/history';
import { attachSheetDrag } from './gestures';
import './dialog.css';

/** A modal dialog. Escape and the backdrop ask `onClose`, which decides. */
export function Dialog(props: {
  labelledBy: string;
  describedBy?: string;
  onClose: () => void;
  /** A sheet comes from the bottom of a phone, and closes with a drag down of its header. */
  sheet?: boolean;
  class?: string;
  role?: 'alertdialog';
  children: JSX.Element;
}) {
  let dialog!: HTMLDialogElement;
  // Back closes the dialog as Escape does
  useLayer(() => props.onClose());
  onSettled(() => {
    dialog.showModal();
    const stopDrag = props.sheet ? attachSheetDrag(dialog, () => props.onClose()) : undefined;
    // Chrome closes the dialog at a repeated Escape, also when `onClose` kept it
    const reopen = () => dialog.showModal();
    dialog.addEventListener('close', reopen);
    return () => {
      dialog.removeEventListener('close', reopen);
      stopDrag?.();
      dialog.close();
    };
  });
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a tap on the backdrop; Escape is the keyboard way
    <dialog
      ref={el => {
        dialog = el;
        el.addEventListener('cancel', event => {
          event.preventDefault();
          props.onClose();
        });
      }}
      class={['dialog', { sheet: props.sheet }, props.class]}
      role={props.role}
      aria-labelledby={props.labelledBy}
      aria-describedby={props.describedBy}
      onClick={event => {
        if (event.target === dialog) props.onClose();
      }}
    >
      {props.children}
    </dialog>
  );
}

/** A question before a step: Delete, Discard. */
export function Confirm(props: {
  title: string;
  body: string;
  ok: string;
  /** Else Cancel. The lock screen passes its own, because it has no app services. */
  cancel?: string;
  danger?: boolean;
  onOk: () => void;
  onCancel: () => void;
}) {
  const id = `confirm-${Math.random().toString(36).slice(2)}`;
  return (
    <Dialog labelledBy={id} onClose={props.onCancel} class="confirm" role="alertdialog">
      <h2 id={id}>{props.title}</h2>
      <p>{props.body}</p>
      <div class="confirm-actions">
        <button type="button" class="button-secondary" onClick={() => props.onCancel()}>
          {props.cancel ?? useApp().i18n.dict().app.cancel}
        </button>
        <button
          type="button"
          class={props.danger ? 'button-danger' : 'button-primary'}
          onClick={() => props.onOk()}
        >
          {props.ok}
        </button>
      </div>
    </Dialog>
  );
}
