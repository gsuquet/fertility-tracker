import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { STORAGE_OBSERVATIONS_KEY } from '../src/utils/storageKeys';
import {
  compatFixture,
  en,
  fixClock,
  openApp,
  openSettings,
  openSettingsPage,
  openTab,
  storedText,
  tab,
} from './fixtures';

const dayCard = (page: Page) => page.getByRole('region', { name: en.dayCard.label });

const logToday = async (page: Page, code: string) => {
  await dayCard(page).getByRole('button', { name: en.dayCard.logTodayButton }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel(en.log.typeCode).fill(code);
  await sheet.getByRole('button', { name: en.log.save, exact: true }).click();
  await expect(sheet).toBeHidden();
};

test.describe('Fertility tracker in a browser', () => {
  test('shows the welcome on the first visit only', async ({ page }) => {
    await fixClock(page);
    await page.goto('/');
    const welcome = page.getByRole('dialog', { name: en.welcome.title });
    await expect(welcome).toBeVisible();
    await welcome.getByRole('button', { name: en.welcome.skip }).click();
    await expect(welcome).toBeHidden();
    await page.reload();
    await expect(tab(page, en.app.tabs.today)).toHaveAttribute('aria-current', 'page');
    await expect(welcome).toBeHidden();
  });

  test('keeps a logged day after a reload', async ({ page }) => {
    await openApp(page);
    await logToday(page, '10KLX3');
    await expect(dayCard(page)).toContainText('10KLX3');
    await page.reload();
    await expect(dayCard(page)).toContainText('10KLX3');
  });

  test('opens the browser data of version 1.70.3 and leaves it as it was', async ({ page }) => {
    const stored = compatFixture('storage-v1.json');
    await openApp(page, { [STORAGE_OBSERVATIONS_KEY]: stored });
    await openTab(page, en.app.tabs.chart);
    await expect(page.getByRole('heading', { name: 'Cycle 3 (now)' })).toBeVisible();
    // Reading the data writes nothing: version 1.70.3 can still open it
    expect(await storedText(page, STORAGE_OBSERVATIONS_KEY)).toBe(stored);
  });

  test('restores a backup of version 1.70.3 and backs up the same file', async ({ page }) => {
    await openApp(page);
    await openSettingsPage(page, en.settings.pages.restore);
    await page.getByLabel(en.settings.restore.choose).setInputFiles({
      name: 'backup.ftbackup',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(compatFixture('backup.ftbackup')),
    });
    await expect(page.getByText(/^55 observations, from /)).toBeVisible();
    await page.getByRole('button', { name: en.settings.restore.ok, exact: true }).click();
    await expect(tab(page, en.app.tabs.today)).toHaveAttribute('aria-current', 'page');

    await openSettingsPage(page, en.settings.pages.backup);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: en.settings.backup.download }).click();
    const file = await (await download).path();
    expect(await readFile(file, 'utf8')).toBe(compatFixture('backup.ftbackup'));
  });

  test('keeps a sighting after a reload, and saves its code', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: en.sightings.add }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: /^0 Dry/ }).click();
    await sheet.getByRole('button', { name: en.sightings.save, exact: true }).click();
    await page.reload();
    await expect(page.getByText(en.sightings.soFar)).toBeVisible();
    await page.getByRole('button', { name: 'Save 0AD for today' }).click();
    await expect(page.getByText(en.sightings.soFar)).toBeHidden();
    await expect(page.getByText('0AD', { exact: true }).first()).toBeVisible();
  });

  test('downloads the calendar file of the daily reminder', async ({ page }) => {
    await openApp(page);
    await openSettingsPage(page, en.settings.pages.reminders);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: en.settings.reminders.create }).click();
    expect((await download).suggestedFilename()).toBe('reminder.ics');
    await expect(page.getByText(en.settings.reminders.oneMore)).toBeVisible();
  });

  test('closes Settings with the Back of the browser', async ({ page }) => {
    await openApp(page);
    await openTab(page, en.app.tabs.insights);
    await openSettingsPage(page, en.settings.pages.theme);
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: en.settings.title })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: en.settings.title })).toBeHidden();
    await expect(tab(page, en.app.tabs.insights)).toHaveAttribute('aria-current', 'page');
  });

  test('moves between pages with the keyboard', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('2');
    await expect(tab(page, en.app.tabs.chart)).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('?');
    await expect(
      page.getByRole('heading', { level: 1, name: en.settings.pages.shortcuts })
    ).toBeVisible();
  });

  test('keeps working offline once loaded', async ({ page, context }) => {
    await openApp(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.reload();
    await expect(tab(page, en.app.tabs.today)).toHaveAttribute('aria-current', 'page');
    await openSettings(page);
  });
});
