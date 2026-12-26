import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { AppContext } from '../app/context';
import type { App } from '../app/context';
import { createI18n } from '../i18n/i18n';
import { createAppLock } from '../state/appLock';
import { createAutoBackups } from '../state/autoBackups';
import { createCycleData } from '../state/cycleData';
import { createNav } from '../state/nav';
import { createSharedChart } from '../state/sharedChart';
import { createSightings } from '../state/sightings';
import { createSync } from '../state/sync';
import type { SyncServices } from '../state/sync';
import { createTheme } from '../state/theme';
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
    const data = overrides.data ?? createCycleData();
    const sync = overrides.sync ?? createSync(data, load);
    app = {
      i18n: createI18n(),
      data,
      backups: createAutoBackups(data),
      sightings: createSightings(),
      sync,
      sharedChart: createSharedChart(data, sync),
      nav: createNav(),
      theme: createTheme(),
      lock: createAppLock(sync),
      ...overrides,
    };
    return <AppContext value={app}>{ui()}</AppContext>;
  });
  return { ...result, app };
}
