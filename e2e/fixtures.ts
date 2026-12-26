import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { en } from '../src/ui/i18n/en';
import type { Dictionary } from '../src/ui/i18n/i18n';
import { STORAGE_HAS_SEEN_WELCOME_KEY } from '../src/utils/storageKeys';

export { en };

/** The texts of one language. */
type Texts = Dictionary;

/** The day after the last day of the 1.70.3 data, so that its last cycle is the current one. */
export const TODAY = '2026-12-01';

/** A file of the data written by version 1.70.3. */
export const compatFixture = (name: string) =>
  readFileSync(new URL(`../src/compat/fixtures/${name}`, import.meta.url), 'utf8');

/** Fixes the browser clock at noon UTC on {@link TODAY}. Timers keep running. */
export const fixClock = async (page: Page) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00Z`));
};

/** Writes browser storage before the app starts, on the first load only. */
export const seedStorage = async (page: Page, items: Record<string, string>) => {
  await page.addInitScript(entries => {
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, items);
};

/** Opens the app on a returning visit, with a fixed date and the given storage. */
export const openApp = async (
  page: Page,
  items: Record<string, string> = {},
  texts: Texts = en
) => {
  await fixClock(page);
  await seedStorage(page, { [STORAGE_HAS_SEEN_WELCOME_KEY]: 'true', ...items });
  await page.goto('/');
  await expect(tab(page, texts.app.tabs.today, texts)).toHaveAttribute('aria-current', 'page');
};

/** The tab bar, at the bottom on a phone and on the side on a desktop. */
export const tabs = (page: Page, texts: Texts = en) =>
  page.getByRole('navigation', { name: texts.app.pages });

/** A button of the tab bar. */
export const tab = (page: Page, name: string, texts: Texts = en) =>
  tabs(page, texts).getByRole('button', { name, exact: true });

/** Opens a page from the tab bar and waits for the page slide to end. */
export const openTab = async (page: Page, name: string, texts: Texts = en) => {
  await tab(page, name, texts).click();
  await expect(tab(page, name, texts)).toHaveAttribute('aria-current', 'page');
  await page.waitForFunction(() => document.getAnimations().length === 0);
};

/** Opens Settings from the gear. */
export const openSettings = async (page: Page) => {
  await page
    .getByRole('banner')
    .getByRole('button', { name: new RegExp(`^${en.app.settings}`) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: en.settings.title })).toBeVisible();
};

/** Opens a page of Settings. */
export const openSettingsPage = async (page: Page, name: string) => {
  await openSettings(page);
  await page
    .locator('.settings-row')
    .and(page.getByRole('button', { name: new RegExp(`^${name}( |$)`) }))
    .click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
};

/** The observations saved in the browser. */
export const storedText = (page: Page, key: string) =>
  page.evaluate(k => window.localStorage.getItem(k), key);
