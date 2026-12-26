import { Match, Switch, createSignal } from 'solid-js';
import { applyUpdate } from '../../pwa/registerServiceWorker';
import { signInAgain } from '../../utils/signIn';
import { needsSignIn } from '../../utils/syncFailure';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';
import { useUpdateReady } from '../state/device';
import { useApp } from './context';

interface Actions {
  onAct: () => void;
  onClose: () => void;
}

function Message(props: Actions & { icon: IconName; text: string; act: string; close: string }) {
  return (
    <div class="top-banner">
      <Icon name={props.icon} size={20} />
      <span>{props.text}</span>
      <button type="button" class="button-primary" onClick={() => props.onAct()}>
        {props.act}
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label={props.close}
        onClick={() => props.onClose()}
      >
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}

/** The message of a new version. */
export function UpdateMessage(props: Actions) {
  const { i18n } = useApp();
  const t = () => i18n.dict().notices;
  return (
    <Message
      icon="refresh"
      text={t().updateReady}
      act={t().reload}
      close={t().updateClose}
      {...props}
    />
  );
}

/** The message of an expired sign-in, which stops the sync. */
export function SignInMessage(props: Actions) {
  const { i18n } = useApp();
  const t = () => i18n.dict().notices;
  return (
    <Message
      icon="lock"
      text={t().signIn}
      act={t().signInAgain}
      close={t().signInClose}
      {...props}
    />
  );
}

/**
 * One message at a time between the header and the main pages, so that a scroll never hides it.
 * The expired sign-in comes first. After its close button, the gear keeps its dot, and the message
 * comes back when the sign-in expires after another sync. After the close button of the new
 * version, About still offers it. The next start shows both again.
 */
export function TopBanner() {
  const { data, nav, sync } = useApp();
  const ready = useUpdateReady();
  const [updateClosed, setUpdateClosed] = createSignal(false);
  /** The time of the last sync when the person closed the message of the sign-in. */
  const [signInClosed, setSignInClosed] = createSignal<number | null | undefined>(undefined);
  const signIn = () =>
    needsSignIn(sync.hasRecord(), sync.lastError()) && signInClosed() !== sync.lastSyncedAt();
  // After a failed save, a reload loses the changes: the notice of the backup comes first
  const allowed = () => !nav.settings() && !data.saveFailed();
  return (
    <div class="top-banner-area" role="status">
      <Switch>
        <Match when={allowed() && signIn()}>
          <SignInMessage
            onAct={() => signInAgain()}
            onClose={() => setSignInClosed(sync.lastSyncedAt())}
          />
        </Match>
        <Match when={allowed() && ready() && !updateClosed()}>
          <UpdateMessage onAct={() => void applyUpdate()} onClose={() => setUpdateClosed(true)} />
        </Match>
      </Switch>
    </div>
  );
}
