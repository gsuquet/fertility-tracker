import type { JSX } from '@solidjs/web';
import { createEffect } from 'solid-js';
import { createI18n } from '../i18n/i18n';
import { createAppLock } from '../state/appLock';
import { createAutoBackups } from '../state/autoBackups';
import { createCycleData } from '../state/cycleData';
import { createNav } from '../state/nav';
import { createSharedChart } from '../state/sharedChart';
import { createSightings } from '../state/sightings';
import { createSync } from '../state/sync';
import { createTheme } from '../state/theme';
import { AppContext } from './context';
import { Shell } from './Shell';

/** The app services around the pages, or around another view such as the gallery. */
export function App(props: { view?: () => JSX.Element }) {
  const data = createCycleData();
  const sync = createSync(data);
  const app = {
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
  createEffect(
    () => app.i18n.language(),
    language => {
      document.documentElement.lang = language;
    }
  );
  createEffect(
    () => app.theme.effective(),
    theme => app.theme.apply(theme)
  );
  return <AppContext value={app}>{props.view ? props.view() : <Shell />}</AppContext>;
}
