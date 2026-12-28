import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { AppContext, createApp } from '../app/context';
import type { App } from '../app/context';
import type { SyncServices } from '../state/sync';
import { STORAGE_HAS_SEEN_WELCOME_KEY } from '../../utils/storageKeys';

/** Renders a part of the pages with the app services, in English unless the test says otherwise. */
export function renderWithApp(
  ui: () => JSX.Element,
  overrides: Partial<App> = {},
  /** The sync code. Without it, the sync code never loads. */
  load: () => Promise<SyncServices> = () => new Promise(() => undefined),
  /** Shows the welcome of a first visit. */
  firstVisit = false
) {
  if (!firstVisit) localStorage.setItem(STORAGE_HAS_SEEN_WELCOME_KEY, 'true');
  let app!: App;
  const result = render(() => {
    app = { ...createApp(load, overrides.data, overrides.sync), ...overrides };
    return <AppContext value={app}>{ui()}</AppContext>;
  });
  return { ...result, app };
}
