import { Show, createSignal } from 'solid-js';
import { hasUserObservations } from '../../domain/backupReminder';
import { showsBadge } from '../../pwa/appBadge';
import { Icon } from '../components/Icon';
import { useToday } from '../state/device';
import { useApp } from './context';

/** The message of the banner, with its actions. */
export function LogMessage(props: { onLog: () => void; onClose: () => void }) {
  const { i18n } = useApp();
  const t = () => i18n.dict().notices;
  return (
    <div class="top-banner">
      <Icon name="edit" size={20} />
      <span>{t().notLogged}</span>
      <button type="button" class="button-primary" onClick={() => props.onLog()}>
        {t().logNow}
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label={t().logClose}
        onClick={() => props.onClose()}
      >
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}

/** Asks for the observation of today. After its close button, it comes back on the next day. */
export function LogBanner() {
  const { data, nav, sync } = useApp();
  const today = useToday();
  const [closedOn, setClosedOn] = createSignal<string | null>(null);
  const shown = () =>
    // Nobody changes the shared chart
    sync.sharedDays() === null &&
    hasUserObservations(data.observations()) &&
    showsBadge(data.observations(), today()) &&
    closedOn() !== today();
  return (
    <Show when={shown()}>
      <LogMessage onLog={() => nav.openLog(today())} onClose={() => setClosedOn(today())} />
    </Show>
  );
}
