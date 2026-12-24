import { Show, createSignal } from 'solid-js';
import { applyUpdate } from '../../pwa/registerServiceWorker';
import { Icon } from '../components/Icon';
import { useUpdateReady } from '../state/device';
import { useApp } from './context';

/**
 * The new version, between the header and the main pages, so that a scroll never hides it. After
 * its close button, About still offers the version, and the next start shows the banner again.
 */
export function UpdateBanner() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().notices;
  const ready = useUpdateReady();
  const [closed, setClosed] = createSignal(false);
  // After a failed save, a reload loses the changes: the notice of the backup comes first
  const shown = () => ready() && !closed() && !nav.settings() && !data.saveFailed();
  return (
    <div class="update-banner-area" role="status">
      <Show when={shown()}>
        <div class="update-banner">
          <Icon name="refresh" size={20} />
          <span>{t().updateReady}</span>
          <button type="button" class="button-primary" onClick={() => void applyUpdate()}>
            {t().reload}
          </button>
          <button
            type="button"
            class="icon-button"
            aria-label={t().updateClose}
            onClick={() => setClosed(true)}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
      </Show>
    </div>
  );
}
