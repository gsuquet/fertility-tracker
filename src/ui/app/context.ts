import { createContext, useContext } from 'solid-js';
import { createI18n } from '../i18n/i18n';
import { createAppLock } from '../state/appLock';
import { createAutoBackups } from '../state/autoBackups';
import { createCycleData } from '../state/cycleData';
import { createNav } from '../state/nav';
import { createSharedChart } from '../state/sharedChart';
import { createSightings } from '../state/sightings';
import { createSync } from '../state/sync';
import { createTheme } from '../state/theme';

export type App = ReturnType<typeof createApp>;

/** The services of the app. A test gives its own data, sync or loader of the sync code. */
export function createApp(
  load?: Parameters<typeof createSync>[1],
  data = createCycleData(),
  sync = createSync(data, load)
) {
  return {
    i18n: createI18n(),
    data,
    nav: createNav(),
    theme: createTheme(),
    backups: createAutoBackups(data),
    sightings: createSightings(),
    sync,
    sharedChart: createSharedChart(data, sync),
    lock: createAppLock(sync),
  };
}

export const AppContext = createContext<App>();
export const useApp = () => useContext(AppContext);
