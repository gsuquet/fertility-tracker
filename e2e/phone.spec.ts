import { expect, test } from '@playwright/test';
import { serializeObservations } from '../src/domain/storageFormat';
import { toObservation } from '../src/domain/storedObservations';
import type { ObservationInput } from '../src/types/crms';
import { fr } from '../src/ui/i18n/fr';
import { STORAGE_LANGUAGE_KEY, STORAGE_OBSERVATIONS_KEY } from '../src/utils/storageKeys';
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

for (const [language, texts] of Object.entries({ en, fr })) {
  test(`On a phone, the tags of the chart stay apart (${language})`, async ({ page }) => {
    const days: ObservationInput[] = [
      { date: '2026-11-26', stretch: '10', modifiers: ['K'], frequency: 'X1' },
      { date: '2026-11-27', bleeding: 'VL', isCycleStart: false },
      { date: '2026-11-28', bleeding: 'VL' },
      { date: '2026-11-29', bleeding: 'VL' },
    ];
    await openApp(
      page,
      {
        [STORAGE_LANGUAGE_KEY]: language,
        [STORAGE_OBSERVATIONS_KEY]: serializeObservations(days.map(toObservation)),
      },
      texts
    );
    await openTab(page, texts.app.tabs.chart, texts);
    for (const mode of [texts.chart.codes, texts.chart.stamps]) {
      await page.getByRole('button', { name: mode, exact: true }).click();
      const gaps = await page.locator('.chart-tag').evaluateAll(tags => {
        const boxes = tags.map(tag => tag.getBoundingClientRect());
        return boxes.slice(1).map((box, i) => box.left - (boxes[i]?.right ?? 0));
      });
      expect(gaps).toHaveLength(4);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2);
    }
  });
}

const browserTextSize = { default: '100%', doubled: '200%' };

for (const [language, texts] of Object.entries({ en, fr })) {
  for (const width of [320, 390]) {
    for (const [size, fontSize] of Object.entries(browserTextSize)) {
      test(`At ${width} px with the ${size} text size, the header and the tab bar fit (${language})`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        await openApp(page, { [STORAGE_LANGUAGE_KEY]: language }, texts);
        await page.addStyleTag({ content: `:root { font-size: ${fontSize}; }` });

        const expectFit = async () => {
          const outside = await page.evaluate(() => {
            const reach = (element: Element) => {
              const text = document.createRange();
              text.selectNodeContents(element);
              return [element.getBoundingClientRect(), text.getBoundingClientRect()];
            };
            const within = (boxes: DOMRect[], left: number, right: number) =>
              boxes.every(box => box.left >= left - 0.5 && box.right <= right + 0.5);
            const header = [...document.querySelectorAll('.app-header button')];
            const tabs = [...document.querySelectorAll('.tab-bar button')];
            return [
              ...header.filter(button => !within(reach(button), 0, window.innerWidth)),
              ...tabs.filter(button => {
                const { left, right } = button.getBoundingClientRect();
                return !within(
                  reach(button),
                  Math.max(left, 0),
                  Math.min(right, window.innerWidth)
                );
              }),
            ].map(button => button.getAttribute('aria-label') ?? button.textContent);
          });
          expect(outside).toEqual([]);
        };

        await expectFit();
        await page.getByRole('button', { name: texts.today.previous }).click();
        await expect(
          page.getByRole('banner').getByRole('button', { name: texts.today.jump, exact: true })
        ).toBeVisible();
        await expectFit();
      });
    }
  }
}
