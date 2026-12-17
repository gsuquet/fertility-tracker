import { Show, createEffect } from 'solid-js';
import { useApp } from './context';
import './toast.css';

const SHOW_FOR = 6000;

/** The note after a change, with Undo when the change can be undone. */
export function Toast() {
  const { i18n, nav } = useApp();
  createEffect(
    () => nav.toast(),
    toast => {
      if (!toast) return;
      const timer = setTimeout(() => nav.hideToast(), SHOW_FOR);
      return () => clearTimeout(timer);
    }
  );
  return (
    <div class="toast-area" role="status" aria-live="polite">
      <Show when={nav.toast()}>
        {toast => (
          <div class="toast">
            <span>{toast().text}</span>
            <Show when={toast().undo}>
              {undo => (
                <button
                  type="button"
                  class="toast-undo"
                  onClick={() => {
                    undo()();
                    nav.hideToast();
                  }}
                >
                  {i18n.dict().app.undo}
                </button>
              )}
            </Show>
          </div>
        )}
      </Show>
    </div>
  );
}
