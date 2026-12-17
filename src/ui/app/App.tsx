import { createEffect } from 'solid-js';
import { createI18n } from '../i18n/i18n';
import { createCycleData } from '../state/cycleData';
import { createNav } from '../state/nav';
import { createTheme } from '../state/theme';
import { AppContext } from './context';
import { Shell } from './Shell';

export function App() {
  const app = {
    i18n: createI18n(),
    data: createCycleData(),
    nav: createNav(),
    theme: createTheme(),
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
  return (
    <AppContext value={app}>
      <Shell />
    </AppContext>
  );
}
