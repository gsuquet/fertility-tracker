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

    test('Reminders has no violation', async ({ page }) => {
      await openSettingsPage(page, en.settings.pages.reminders);
      expect(await violations(page)).toEqual([]);
    });

    test('a sighting and the code of the day have no violation', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-12-02T12:00:00Z'));
      await page.reload();
      await page.getByRole('button', { name: en.sightings.add }).click();
      const sheet = page.getByRole('dialog');
      await sheet.getByRole('button', { name: /^10 2.5/ }).click();
      expect(await violations(page)).toEqual([]);
      await sheet.getByRole('button', { name: en.sightings.save, exact: true }).click();
      await expect(page.getByText(en.sightings.soFar)).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });

    test('Catch up has no violation', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-12-03T12:00:00Z'));
      await page.reload();
      await page.getByRole('button', { name: en.missed.open }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await violations(page)).toEqual([]);
      await page.getByRole('button', { name: en.catchUp.leave }).click();
      await page.getByRole('button', { name: en.catchUp.leave }).click();
      await expect(page.getByRole('heading', { name: en.catchUp.done })).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });

    test('About has no violation', async ({ page }) => {
      await openSettingsPage(page, en.settings.pages.about);
      expect(await violations(page)).toEqual([]);
    });
  });
}
