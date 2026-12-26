import { createContext, useContext } from 'solid-js';
import type { I18n } from '../i18n/i18n';
import type { AppLock } from '../state/appLock';
import type { AutoBackups } from '../state/autoBackups';
import type { CycleData } from '../state/cycleData';
import type { Nav } from '../state/nav';
import type { SharedChart } from '../state/sharedChart';
import type { Sightings } from '../state/sightings';
import type { Sync } from '../state/sync';
import type { Theme } from '../state/theme';

export interface App {
  i18n: I18n;
  data: CycleData;
  nav: Nav;
  theme: Theme;
  backups: AutoBackups;
  sightings: Sightings;
  sync: Sync;
  sharedChart: SharedChart;
  lock: AppLock;
}

export const AppContext = createContext<App>();
export const useApp = () => useContext(AppContext);
