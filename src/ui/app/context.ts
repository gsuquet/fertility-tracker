import { createContext, useContext } from 'solid-js';
import type { I18n } from '../i18n/i18n';
import type { CycleData } from '../state/cycleData';
import type { Nav } from '../state/nav';
import type { Theme } from '../state/theme';

export interface App {
  i18n: I18n;
  data: CycleData;
  nav: Nav;
  theme: Theme;
}

export const AppContext = createContext<App>();
export const useApp = () => useContext(AppContext);
