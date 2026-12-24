import { Show, createSignal } from 'solid-js';
import { applyUpdate } from '../../pwa/registerServiceWorker';
import { Icon } from '../components/Icon';
import { useUpdateReady } from '../state/device';
import { useApp } from './context';

/** The message of the banner, with its actions. */
export function UpdateMessage(props: { onReload: () => void; onClose: () => void }) {
  const { i18n } = useApp();
  const t = () => i18n.dict().notices;
  return (
    <div class="update-banner">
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
 * The new version, between the header and the main pages, so that a scroll never hides it. After
 * its close button, About still offers the version, and the next start shows the banner again.
 */
export function UpdateBanner() {
  const { data, nav } = useApp();
  const ready = useUpdateReady();
  const [closed, setClosed] = createSignal(false);
  // After a failed save, a reload loses the changes: the notice of the backup comes first
  const shown = () => ready() && !closed() && !nav.settings() && !data.saveFailed();
  return (
    <div class="update-banner-area" role="status">
      <Show when={shown()}>
        <UpdateMessage onReload={() => void applyUpdate()} onClose={() => setClosed(true)} />
      </Show>
    </div>
  );
}
