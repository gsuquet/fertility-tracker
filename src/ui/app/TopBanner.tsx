import { Show, createSignal } from 'solid-js';
import { applyUpdate } from '../../pwa/registerServiceWorker';
import { Icon } from '../components/Icon';
import { useUpdateReady } from '../state/device';
import { LogBanner } from './LogBanner';
import { useApp } from './context';

/** The message of the banner, with its actions. */
export function UpdateMessage(props: { onReload: () => void; onClose: () => void }) {
  const { i18n } = useApp();
  const t = () => i18n.dict().notices;
  return (
    <div class="top-banner">
      <Icon name="refresh" size={20} />
      <span>{t().updateReady}</span>
      <button type="button" class="button-primary" onClick={() => props.onReload()}>
        {t().reload}
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label={t().updateClose}
        onClick={() => props.onClose()}
      >
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}

/**
 * One message at a time between the header and the main pages, so that a scroll never hides it: the
 * new version, else the reminder to log today. After the close button of the new version, About
 * still offers it, and the next start shows the banner again.
 */
export function TopBanner() {
  const { data, nav } = useApp();
  const ready = useUpdateReady();
  const [closed, setClosed] = createSignal(false);
  // After a failed save, a reload loses the changes: the notice of the backup comes first
  const allowed = () => !nav.settings() && !data.saveFailed();
  return (
    <div class="top-banner-area" role="status">
      <Show when={allowed()}>
        <Show when={ready() && !closed()} fallback={<LogBanner />}>
          <UpdateMessage onReload={() => void applyUpdate()} onClose={() => setClosed(true)} />
        </Show>
      </Show>
    </div>
  );
}
