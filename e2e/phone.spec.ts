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

  test('floats the tab bar over every page, with the page in the width', async ({ page }) => {
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    for (const name of Object.values(en.app.tabs)) {
      await openTab(page, name);
      const bar = await tabs(page).boundingBox();
      expect(bar).toMatchObject({ width: width - 24, x: 12 });
      expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBeCloseTo(height - 12, 0);
      expect((await page.getByRole('main').boundingBox())?.height).toBeGreaterThan(
        bar?.y ?? height
      );
      const content = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(content).toBeLessThanOrEqual(width);
    }
  });

  test('scrolls the end of every page clear of the tab bar', async ({ page }) => {
    for (const name of Object.values(en.app.tabs)) {
      await openTab(page, name);
      const end = await page.getByRole('main').evaluate(main => {
        main.scrollTop = main.scrollHeight;
        return Math.max(...[...main.children].map(child => child.getBoundingClientRect().bottom));
      });
      // The scroll position is a whole number of pixels
      expect(end).toBeLessThan(((await tabs(page).boundingBox())?.y ?? 0) + 1);
    }
  });

  test('moves a button from behind the tab bar when it gets the focus', async ({ page }) => {
    const button = page.getByRole('main').getByRole('button').last();
    const end = async () => {
      const box = await button.boundingBox();
      return (box?.y ?? 0) + (box?.height ?? 0);
    };
    const barTop = async () => (await tabs(page).boundingBox())?.y ?? 0;
    await page.setViewportSize({ width: 390, height: Math.ceil(await end()) + 20 });
    expect(await end()).toBeGreaterThan(await barTop());
    await button.focus();
    await expect.poll(async () => (await barTop()) - (await end())).toBeGreaterThanOrEqual(0);
  });

  test('floats the date and the actions over the page, in two pills', async ({ page }) => {
    const { width } = page.viewportSize() ?? { width: 0 };
    const header = page.getByRole('banner');
    const main = page.getByRole('main');
    const pills = () =>
      header.locator('.header-pill').evaluateAll(all =>
        all.map(pill => {
          const { left, right, top, bottom } = pill.getBoundingClientRect();
          return { left, right, top, bottom, color: getComputedStyle(pill).backgroundColor };
        })
      );
    const contentTop = () =>
      main.evaluate(element => element.firstElementChild?.getBoundingClientRect().top ?? 0);

    const [date, actions] = await pills();
    expect(date).toMatchObject({ left: 12, top: 8 });
    expect(actions).toMatchObject({ right: width - 12, top: 8 });
    expect(actions?.left).toBeGreaterThan(date?.right ?? width);
    expect(actions?.color).toBe(date?.color);
    await expect(
      header.locator('.header-pill').first().getByRole('img', { name: en.shell.brand })
    ).toBeVisible();
    expect((await main.boundingBox())?.y).toBe(0);
    expect(await contentTop()).toBeGreaterThanOrEqual(date?.bottom ?? 0);

    await header.getByRole('button', { name: en.today.previous }).click();
    const [pastDate, pastActions] = await pills();
    expect(pastDate?.color).not.toBe(date?.color);
    expect(pastActions).toEqual(actions);

    await header.getByRole('button', { name: en.today.backToToday }).click();
    expect((await pills())[0]?.color).toBe(date?.color);

    await openTab(page, en.app.tabs.insights);
    await main.evaluate(element => {
      element.scrollTop = 40;
    });
    expect(await contentTop()).toBeLessThan((await pills())[0]?.bottom ?? 0);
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

for (const width of [320, 360]) {
  test(`At ${width} px, the header stays on one row with the widest French date`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 640 });
    await openApp(page, { [STORAGE_LANGUAGE_KEY]: 'fr' }, fr);
    await page.clock.setFixedTime(new Date('2026-10-01T12:00:00Z'));
    await page.reload();
    await page.getByRole('button', { name: fr.today.previous }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('mer. 30 sept.');
    const tops = await page
      .locator('.header-pill')
      .evaluateAll(pills => pills.map(pill => pill.getBoundingClientRect().top));
    expect(tops).toEqual([8, 8]);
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
          page.getByRole('banner').getByRole('button', { name: texts.today.backToToday })
        ).toBeVisible();
        await expectFit();
      });
    }
  }
}
