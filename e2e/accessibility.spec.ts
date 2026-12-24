import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { STORAGE_OBSERVATIONS_KEY, STORAGE_THEME_KEY } from '../src/utils/storageKeys';
import { compatFixture, en, openApp, openSettings, openSettingsPage, openTab } from './fixtures';

/** Every WCAG 2 A and AA violation on the page, as "rule target" pairs. */
const violations = async (page: Page) => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return results.violations.flatMap(v => v.nodes.map(n => `${v.id} ${n.target.join(' ')}`));
};

for (const theme of ['light', 'dark']) {
  test.describe(`Accessibility in the ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await openApp(page, {
        [STORAGE_OBSERVATIONS_KEY]: compatFixture('storage-v1.json'),
        [STORAGE_THEME_KEY]: theme,
      });
    });

    for (const name of Object.values(en.app.tabs)) {
      test(`${name} has no violation`, async ({ page }) => {
        await openTab(page, name);
        expect(await violations(page)).toEqual([]);
      });
    }

    test('Settings has no violation', async ({ page }) => {
      await openSettings(page);
      expect(await violations(page)).toEqual([]);
    });

    test('About has no violation', async ({ page }) => {
      await openSettingsPage(page, en.settings.pages.about);
      expect(await violations(page)).toEqual([]);
    });
  });
}
