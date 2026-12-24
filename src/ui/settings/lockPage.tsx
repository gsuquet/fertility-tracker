import { Show, createSignal, onSettled } from 'solid-js';
import { LOCK_AFTER_MINUTES, MIN_PASSCODE_LENGTH, passcodeProblem } from '../../domain/appLock';
import type { LockAfter, LockRecord } from '../../domain/appLock';
import { isPasskeySupported } from '../../utils/passkey';
import { useApp } from '../app/context';
import { Confirm } from '../components/Dialog';
import { Choices } from './rows';

function TurnOn() {
  const { i18n, lock } = useApp();
  const t = () => i18n.dict().settings.lock;
  const [error, setError] = createSignal('');
  const [working, setWorking] = createSignal(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const field = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
    const passcode = field('passcode');
    const problem = passcodeProblem(passcode);
    if (problem) {
      setError(
        problem === 'short' ? i18n.format(t().tooShort, { n: MIN_PASSCODE_LENGTH }) : t().tooSimple
      );
      return;
    }
    if (passcode !== field('again')) {
      setError(t().mismatch);
      return;
    }
    setError('');
    setWorking(true);
    try {
      await lock.turnOn(passcode);
    } catch {
      setError(t().failed);
    }
    setWorking(false);
  };

  return (
    <form class="card settings-panel" onSubmit={submit}>
      <p class="settings-panel-body">{t().intro}</p>
      <label class="settings-field">
        {t().passcode}
        <input type="password" name="passcode" autocomplete="new-password" />
      </label>
      <label class="settings-field">
        {t().again}
        <input type="password" name="again" autocomplete="new-password" />
      </label>
      <p class="settings-note">{i18n.format(t().rule, { n: MIN_PASSCODE_LENGTH })}</p>
      <p class="settings-error" role="alert">
        {error()}
      </p>
      <button type="submit" class="button-primary" disabled={working()}>
        {working() ? t().working : t().turnOn}
      </button>
      <p class="settings-note">{t().warning}</p>
    </form>
  );
}

/** Face ID or a fingerprint: a passkey that unlocks the app, beside the passcode. */
function Passkey(props: { record: LockRecord }) {
  const { i18n, lock } = useApp();
  const t = () => i18n.dict().settings.lock;
  const [error, setError] = createSignal('');
  const [working, setWorking] = createSignal(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const input = (event.currentTarget as HTMLFormElement).elements.namedItem(
      'current'
    ) as HTMLInputElement;
    setError('');
    setWorking(true);
    const result = await lock.addPasskey(input.value, i18n.dict().app.name).catch(() => 'failed');
    setWorking(false);
    if (result === 'added') return;
    setError(
      result === 'passcode'
        ? t().passkeyWrong
        : result === 'device'
          ? t().passkeyDevice
          : t().failed
    );
    input.value = '';
  };

  return (
    <section class="settings-group">
      <h2>{t().passkeyTitle}</h2>
      <Show
        when={props.record.passkey}
        fallback={
          <form class="card settings-panel" onSubmit={submit}>
            <p class="settings-panel-body">{t().passkeyIntro}</p>
            <label class="settings-field">
              {t().passkeyPasscode}
              <input type="password" name="current" autocomplete="current-password" />
            </label>
            <p class="settings-error" role="alert">
              {error()}
            </p>
            <button type="submit" class="button-primary" disabled={working()}>
              {working() ? t().passkeyWorking : t().passkeyTurnOn}
            </button>
          </form>
        }
      >
        <div class="card settings-panel">
          <p class="settings-panel-body">{t().passkeyOn}</p>
          <button type="button" class="button-secondary" onClick={() => lock.removePasskey()}>
            {t().passkeyTurnOff}
          </button>
        </div>
      </Show>
      <p class="settings-note">{t().passkeyNote}</p>
    </section>
  );
}

function LockOn(props: { record: LockRecord }) {
  const { i18n, lock } = useApp();
  const t = () => i18n.dict().settings.lock;
  const [asking, setAsking] = createSignal(false);
  const [passkeys, setPasskeys] = createSignal(false);
  onSettled(() => {
    void isPasskeySupported().then(setPasskeys);
  });
  const [error, setError] = createSignal('');
  const turnOff = async () => {
    setAsking(false);
    await lock.turnOff().catch(() => setError(t().failed));
  };
  return (
    <>
      <div class="card settings-panel">
        <p class="settings-panel-body">{t().on}</p>
        <button type="button" class="button-primary" onClick={() => void lock.lockNow()}>
          {t().lockNow}
        </button>
        <p class="settings-error" role="alert">
          {error()}
        </p>
      </div>
      <Choices<`${LockAfter}`>
        name="after"
        label={t().after}
        options={LOCK_AFTER_MINUTES.map(n => ({ value: `${n}`, label: t().afterOptions[n] }))}
        value={`${props.record.after}`}
        onChange={value => lock.setAfter(Number(value) as LockAfter)}
      />
      <Show when={passkeys() || props.record.passkey}>
        <Passkey record={props.record} />
      </Show>
      <button type="button" class="settings-danger" onClick={() => setAsking(true)}>
        {t().turnOff}
      </button>
      <Show when={asking()}>
        <Confirm
          title={t().offTitle}
          body={t().offBody}
          ok={t().offOk}
          cancel={i18n.dict().app.cancel}
          danger
          onOk={() => void turnOff()}
          onCancel={() => setAsking(false)}
        />
      </Show>
    </>
  );
}

/** The app lock: a passcode that encrypts the chart in this browser. */
export function LockPage() {
  const { i18n, lock } = useApp();
  return (
    <>
      <Show when={lock.record()} fallback={<TurnOn />}>
        {record => <LockOn record={record()} />}
      </Show>
      <p class="settings-note">{i18n.dict().settings.lock.limits}</p>
    </>
  );
}
