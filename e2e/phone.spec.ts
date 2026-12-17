import { expect, test } from '@playwright/test';
import { STORAGE_OBSERVATIONS_KEY } from '../src/utils/storageKeys';
import { compatFixture, en, openApp, openTab, tab, tabs } from './fixtures';

test.describe('On a phone', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page, { [STORAGE_OBSERVATIONS_KEY]: compatFixture('storage-v1.json') });
  });

  test('keeps the tab bar at the bottom and every page in the width', async ({ page }) => {
    const viewport = page.viewportSize();
    for (const name of Object.values(en.app.tabs)) {
      await openTab(page, name);
      const bar = await tabs(page).boundingBox();
      expect(bar?.y && bar.y + bar.height).toBeCloseTo(viewport?.height ?? 0, 0);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(viewport?.width ?? 0);
    }
  });

  test('swipes to the previous day on Today', async ({ page }) => {
    const title = page.getByRole('banner').getByRole('heading', { level: 1 });
    const before = await title.textContent();
    // A real finger: the pointer events of a touch, from left to right
    await page.locator('.today').evaluate(today => {
      const fire = (type: string, x: number) =>
        today.dispatchEvent(
          new PointerEvent(type, {
            clientX: x,
            clientY: 300,
            pointerId: 1,
            pointerType: 'touch',
            bubbles: true,
          })
        );
      fire('pointerdown', 60);
      fire('pointermove', 160);
      fire('pointermove', 300);
      fire('pointerup', 300);
    });
    await expect(title).not.toHaveText(before ?? '');
    await expect(tab(page, en.app.tabs.today)).toHaveAttribute('aria-current', 'page');
  });
});
