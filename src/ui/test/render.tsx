import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { AppContext } from '../app/context';
import type { App } from '../app/context';
import { createI18n } from '../i18n/i18n';
import { createCycleData } from '../state/cycleData';
import { createNav } from '../state/nav';
import { createTheme } from '../state/theme';

/** Renders a part of the pages with the app services, in English unless the test says otherwise. */
export function renderWithApp(ui: () => JSX.Element, overrides: Partial<App> = {}) {
  let app!: App;
  const result = render(() => {
    app = {
      i18n: createI18n(),
      data: createCycleData(),
      nav: createNav(),
      theme: createTheme(),
      ...overrides,
    };
    return <AppContext value={app}>{ui()}</AppContext>;
  });
  return { ...result, app };
}
