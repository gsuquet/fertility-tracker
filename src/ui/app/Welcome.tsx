import { For, Match, Show, Switch, createSignal } from 'solid-js';
import { hasUserObservations } from '../../domain/backupReminder';
import { readStorage, writeStorage } from '../../utils/storage';
import { STORAGE_HAS_SEEN_WELCOME_KEY } from '../../utils/storageKeys';
import { Dialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { Stamp } from '../components/Stamp';
import { stampName } from '../components/stamp';
import type { StampKind } from '../components/stamp';
import { useApp } from './context';
import './welcome.css';

const STAMPS: StampKind[] = ['RED', 'DARK_GREEN', 'WHITE_BABY', 'LIGHT_GREEN_BABY_1', 'YELLOW'];
const STEPS = [0, 1, 2];

/** The first visit: privacy, the stamps, then a start with demo cycles or a backup. */
export function Welcome() {
  const { i18n, data, nav, sync } = useApp();
  const t = () => i18n.dict().welcome;
  const [open, setOpen] = createSignal(!readStorage(STORAGE_HAS_SEEN_WELCOME_KEY));
  const [step, setStep] = createSignal(0);
  const close = () => {
    writeStorage(STORAGE_HAS_SEEN_WELCOME_KEY, 'true');
    setOpen(false);
  };
  // A device in a vault never loads the demo days, and the demo never replaces a chart
  const demoAllowed = () => sync.hasRecord() === false && !hasUserObservations(data.observations());
  return (
    <Show when={open()}>
      <Dialog labelledBy="welcome-title" onClose={close} class="welcome">
        <header class="welcome-header">
          <span class="brand" aria-hidden="true">
            <Icon name="sprout" size={18} stroke={2} />
          </span>
          <h2 id="welcome-title">{t().title}</h2>
          <button type="button" class="text-button" onClick={close}>
            {t().skip}
          </button>
        </header>
        <Switch>
          <Match when={step() === 0}>
            <section class="welcome-step">
              <h3>{t().privacyTitle}</h3>
              <p>{t().privacy}</p>
              <h3>{t().methodTitle}</h3>
              <p>{t().method}</p>
              <p class="welcome-legal">{i18n.dict().settings.disclaimer}</p>
            </section>
          </Match>
          <Match when={step() === 1}>
            <section class="welcome-step">
              <h3>{t().stampsTitle}</h3>
              <ul class="welcome-stamps">
                <For each={STAMPS}>
                  {kind => (
                    <li>
                      <Stamp kind={kind} size={32} decorative />
                      <span>{stampName(i18n.dict(), kind)}</span>
                    </li>
                  )}
                </For>
              </ul>
              <p>{t().stampsNote}</p>
            </section>
          </Match>
          <Match when={step() === 2}>
            <section class="welcome-step">
              <h3>{t().startTitle}</h3>
              <p>{t().start}</p>
              <div class="welcome-start">
                <button type="button" class="button-primary" onClick={close}>
                  {t().startFresh}
                </button>
                <Show when={demoAllowed()}>
                  <button
                    type="button"
                    class="button-secondary"
                    onClick={() => {
                      data.loadDemoData();
                      close();
                    }}
                  >
                    {t().demo}
                  </button>
                </Show>
                <button
                  type="button"
                  class="button-secondary"
                  onClick={() => {
                    close();
                    nav.openSettings('restore');
                  }}
                >
                  {t().restore}
                </button>
              </div>
            </section>
          </Match>
        </Switch>
        <footer class="welcome-footer">
          <ol class="welcome-dots" aria-label={t().steps}>
            <For each={STEPS}>
              {n => (
                <li>
                  <button
                    type="button"
                    aria-label={i18n.format(t().step, { n: n + 1 })}
                    aria-current={step() === n ? 'step' : undefined}
                    onClick={() => setStep(n)}
                  />
                </li>
              )}
            </For>
          </ol>
          <Show when={step() > 0}>
            <button type="button" class="button-secondary" onClick={() => setStep(step() - 1)}>
              {t().previous}
            </button>
          </Show>
          <Show when={step() < 2}>
            <button type="button" class="button-primary" onClick={() => setStep(step() + 1)}>
              {t().next}
            </button>
          </Show>
        </footer>
      </Dialog>
    </Show>
  );
}
