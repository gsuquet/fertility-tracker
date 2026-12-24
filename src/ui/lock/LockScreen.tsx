import { Show, createEffect, createSignal, onSettled } from 'solid-js';
import { unlock, unlockWithPasskey } from '../../domain/appLock';
import type { LockRecord } from '../../domain/appLock';
import { eraseDevice } from '../../utils/eraseDevice';
import { passkeySecret } from '../../utils/passkey';
import { STORAGE_LOCK_KEY } from '../../utils/storageKeys';
import { Confirm } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { createI18n } from '../i18n/i18n';
import { createTheme } from '../state/theme';
import './lock.css';

/** The screen before the app when the app lock is on. The app starts after the unlock. */
export function LockScreen(props: {
  record: LockRecord;
  onUnlock: (key: CryptoKey) => Promise<void>;
}) {
  const i18n = createI18n();
  const theme = createTheme();
  const t = () => i18n.dict().lock;
  const [error, setError] = createSignal('');
  const [working, setWorking] = createSignal(false);
  const [asking, setAsking] = createSignal(false);
  createEffect(
    () => theme.effective(),
    value => theme.apply(value)
  );
  createEffect(
    () => i18n.language(),
    language => {
      document.documentElement.lang = language;
    }
  );

  onSettled(() => {
    // Another tab turned the lock off or changed it: the page starts again from the new record
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_LOCK_KEY || event.key === null) window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  });

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const input = (event.currentTarget as HTMLFormElement).elements.namedItem(
      'passcode'
    ) as HTMLInputElement;
    setError('');
    setWorking(true);
    const key = await unlock(props.record, input.value);
    if (key) {
      await props.onUnlock(key);
      return;
    }
    setWorking(false);
    setError(t().wrong);
    input.value = '';
    input.focus();
  };
  const withPasskey = async (passkey: { id: string; salt: string }) => {
    setError('');
    setWorking(true);
    const secret = await passkeySecret(passkey.id, passkey.salt);
    const key = secret && (await unlockWithPasskey(props.record, secret));
    if (key) {
      await props.onUnlock(key);
      return;
    }
    setWorking(false);
    setError(t().passkeyFailed);
  };
  const erase = async () => {
    setAsking(false);
    await eraseDevice();
    window.location.reload();
  };

  return (
    <main class="lock">
      <form class="card lock-card" onSubmit={submit}>
        <span class="lock-icon" aria-hidden="true">
          <Icon name="lock" size={28} stroke={1.8} />
        </span>
        <h1>{t().title}</h1>
        <p>{t().body}</p>
        <Show when={props.record.passkey}>
          {passkey => (
            <button
              type="button"
              class="button-secondary"
              disabled={working()}
              onClick={() => void withPasskey(passkey())}
            >
              {t().passkey}
            </button>
          )}
        </Show>
        <label class="lock-field">
          {t().passcode}
          <input type="password" name="passcode" autocomplete="current-password" autofocus />
        </label>
        <p class="lock-error" role="alert">
          {error()}
        </p>
        <button type="submit" class="button-primary" disabled={working()}>
          {working() ? t().working : t().unlock}
        </button>
        <button type="button" class="lock-forgot" onClick={() => setAsking(true)}>
          {t().forgot}
        </button>
      </form>
      <Show when={asking()}>
        <Confirm
          title={t().forgotTitle}
          body={t().forgotBody}
          ok={t().erase}
          cancel={i18n.dict().app.cancel}
          danger
          onOk={() => void erase()}
          onCancel={() => setAsking(false)}
        />
      </Show>
    </main>
  );
}
