import { Show, createSignal, onSettled } from 'solid-js';
import { signInAgain } from '../../utils/signIn';
import { useApp } from '../app/context';
import { Dialog } from '../components/Dialog';
import type { DeleteRefusal } from '../state/sharedChart';

/**
 * The question before a synced device deletes or replaces its days: on this device only, which
 * leaves the sync, or on all devices. `onOk` runs when the device is ready for the change.
 */
export function ScopeDialog(props: {
  title: string;
  body: string;
  /** The two actions, and what the second one does to the other devices. */
  texts: { here: string; everywhere: string; everywhereNote: string };
  onOk: () => void;
  onCancel: () => void;
}) {
  const { i18n, sharedChart } = useApp();
  const t = () => i18n.dict().settings.scope;
  const [working, setWorking] = createSignal(false);
  const [refusal, setRefusal] = createSignal<DeleteRefusal | null>(null);
  let open = true;
  onSettled(() => () => {
    open = false;
  });
  const cancel = () => {
    if (!working()) props.onCancel();
  };
  const run = async (prepare: () => Promise<DeleteRefusal | null>) => {
    if (working()) return;
    setWorking(true);
    setRefusal(null);
    const refused = await prepare();
    if (!open) return;
    setWorking(false);
    if (refused) setRefusal(refused);
    else props.onOk();
  };
  const reason = (refused: DeleteRefusal) => {
    const s = i18n.dict().sync;
    if ('unsent' in refused) return t().unsent;
    return 'held' in refused ? s.held[refused.held] : s[refused.failure];
  };
  const signIn = () => {
    const refused = refusal();
    return refused !== null && 'failure' in refused && refused.failure === 'signIn';
  };
  // The buttons stay enabled for the browser while an action runs, so that the focus stays
  return (
    <Dialog
      labelledBy="scope-title"
      describedBy="scope-body"
      onClose={cancel}
      class="confirm"
      role="alertdialog"
    >
      <h2 id="scope-title">{props.title}</h2>
      <div id="scope-body">
        <p>{props.body}</p>
        <p>{t().hereNote}</p>
        <p>{props.texts.everywhereNote}</p>
      </div>
      <Show when={refusal()}>
        {refused => (
          <p class="settings-scope-refused" role="alert">
            {`${t().refused} ${reason(refused())}`}
          </p>
        )}
      </Show>
      <div class="confirm-actions settings-scope-actions">
        <Show when={signIn()}>
          <button type="button" class="button-secondary" onClick={() => signInAgain()}>
            {i18n.dict().sync.reload}
          </button>
        </Show>
        <button
          type="button"
          class="button-danger"
          aria-disabled={working() ? 'true' : 'false'}
          onClick={() => void run(sharedChart.leave)}
        >
          {working() ? i18n.dict().sync.working : props.texts.here}
        </button>
        <button
          type="button"
          class="button-danger"
          aria-disabled={working() ? 'true' : 'false'}
          onClick={() => void run(sharedChart.prepareDelete)}
        >
          {props.texts.everywhere}
        </button>
        <button
          // The dialog opens with the focus on the safe button
          ref={el => el.setAttribute('autofocus', '')}
          type="button"
          class="button-secondary"
          aria-disabled={working() ? 'true' : 'false'}
          onClick={cancel}
        >
          {i18n.dict().app.cancel}
        </button>
      </div>
    </Dialog>
  );
}
