import { fireEvent, screen, waitFor, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import * as badge from '../../../pwa/appBadge';
import type { InstallMode } from '../../../pwa/installPrompt';
import { promptInstall } from '../../../pwa/installPrompt';
import { applyUpdate, checkForUpdate } from '../../../pwa/registerServiceWorker';
import type { UpdateCheckResult } from '../../../pwa/registerServiceWorker';
import * as storage from '../../../utils/storage';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { downloadBackupFile } from '../../../utils/exportUtils';
import {
  STORAGE_INSTALL_BANNER_CLOSED_KEY,
  STORAGE_SHARED_CHART_KEY,
} from '../../../utils/storageKeys';
import { serializeVaultDays } from '../../../domain/sync/vaultContent';
import { Shell } from '../../app/Shell';
import { setShortcutsOn } from '../../state/device';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';

const pwa = vi.hoisted(() => ({
  mode: null as InstallMode,
  ios: false,
  ready: false,
  listeners: [] as (() => void)[],
}));
vi.mock('../../../pwa/installPrompt', () => ({
  getInstallMode: () => pwa.mode,
  subscribeToInstall: (listener: () => void) => {
    pwa.listeners.push(listener);
    return () => undefined;
  },
  promptInstall: vi.fn(async () => undefined),
  isIos: () => pwa.ios,
  isInstalled: () => true,
}));
vi.mock('../../../pwa/registerServiceWorker', () => ({
  isUpdateReady: () => pwa.ready,
  subscribeToUpdate: (listener: () => void) => {
    pwa.listeners.push(listener);
    return () => undefined;
  },
  applyUpdate: vi.fn(),
  checkForUpdate: vi.fn<() => Promise<UpdateCheckResult>>(),
}));
vi.mock('../../../pwa/appBadge', async original => ({
  ...(await original<object>()),
  isBadgeSupported: vi.fn(() => true),
  updateAppBadge: vi.fn(),
}));
vi.mock('../../../utils/exportUtils', async original => ({
  ...(await original<object>()),
  downloadBackupFile: vi.fn(),
}));

const today = getTodayStr();
const clock = { time: 1, counter: 0, member: 'm' };
const open = (page: string | null = 'home') => {
  const view = renderWithApp(() => <Shell />);
  if (page) view.app.nav.openSettings(page);
  flush();
  return view;
};
const click = (name: string | RegExp, where: HTMLElement = document.body) => {
  fireEvent.click(within(where).getByRole('button', { name }));
  flush();
};
const press = (key: string, init: KeyboardEventInit = {}) => {
  fireEvent.keyDown(document.body, { key, ...init });
  flush();
};
const notify = () => {
  for (const listener of pwa.listeners) listener();
  flush();
};

describe('install', () => {
  beforeEach(() => {
    pwa.mode = null;
    pwa.ready = false;
    pwa.listeners = [];
  });

  it('has no install row when the browser cannot install', () => {
    open();
    expect(screen.queryByRole('button', { name: /^Install the app/ })).toBeNull();
  });

  it('opens the prompt of the browser', () => {
    pwa.mode = 'prompt';
    open();
    click(/^Install the app/);
    expect(promptInstall).toHaveBeenCalled();
  });

  it('gives the steps of Safari, with a backup first', () => {
    pwa.mode = 'ios';
    const { app } = open();
    click(/^Install the app/);
    expect(app.nav.settings()).toBe('install');
    click('Back up my data');
    expect(downloadBackupFile).toHaveBeenCalled();
    expect(screen.getByText('The backup file is downloaded.')).toHaveAttribute('role', 'status');
    expect(app.data.lastBackupDate()).toBe(today);
  });

  it('offers the install once the chart has three days, until it is closed', () => {
    storeObservations([0, 1, 2].map(n => ({ id: `d${n}`, date: addDays(today, -n) })));
    const first = open(null);
    expect(screen.queryByRole('complementary')).toBeNull();
    pwa.mode = 'ios';
    notify();
    const banner = screen.getByRole('complementary', { name: 'Install the app' });
    click('Close the install message', banner);
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(localStorage.getItem(STORAGE_INSTALL_BANNER_CLOSED_KEY)).toBe('true');
    first.unmount();
    localStorage.removeItem(STORAGE_INSTALL_BANNER_CLOSED_KEY);
    const { app } = open(null);
    click('Install', screen.getByRole('complementary'));
    expect(app.nav.settings()).toBe('install');
  });

  it('gives the place of the banner to a new version', () => {
    storeObservations([0, 1, 2].map(n => ({ id: `d${n}`, date: addDays(today, -n) })));
    pwa.mode = 'prompt';
    pwa.ready = true;
    open(null);
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.getByText('A new version is ready.')).toBeInTheDocument();
  });
});

describe('updates', () => {
  beforeEach(() => {
    pwa.ready = false;
    pwa.listeners = [];
  });

  it('checks for a new version and tells the result', async () => {
    let answer: (result: UpdateCheckResult) => void = () => undefined;
    vi.mocked(checkForUpdate).mockImplementation(
      () =>
        new Promise(resolve => {
          answer = resolve;
        })
    );
    open('about');
    click('Check for updates');
    expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    answer('latest');
    await waitFor(() => {
      flush();
      expect(screen.getByText('You have the latest version.')).toBeInTheDocument();
    });
    for (const [result, text] of [
      ['failed', 'The check failed'],
      ['unavailable', 'not available in this browser'],
    ] as const) {
      vi.mocked(checkForUpdate).mockResolvedValue(result);
      click('Check for updates');
      await waitFor(() => {
        flush();
        expect(screen.getByText(new RegExp(text))).toBeInTheDocument();
      });
    }
    pwa.ready = true;
    notify();
    click('Reload to update');
    expect(applyUpdate).toHaveBeenCalled();
  });

  it('asks for a backup before the reload when a save failed', () => {
    const { app } = open('about');
    vi.spyOn(storage, 'writeStorage').mockReturnValue(false);
    app.data.saveObservation({ date: getTodayStr() });
    vi.mocked(storage.writeStorage).mockRestore();
    pwa.ready = true;
    notify();
    expect(screen.queryByRole('button', { name: 'Reload to update' })).toBeNull();
    click('Back up now');
    expect(downloadBackupFile).toHaveBeenCalledWith(app.data.exportDataJson());
    expect(screen.getByRole('button', { name: 'Reload to update' })).toBeInTheDocument();
  });
});

describe('the badge', () => {
  afterEach(() => badge.disableBadge());

  it('has no switch without the Badging API', () => {
    vi.mocked(badge.isBadgeSupported).mockReturnValueOnce(false);
    open('reminders');
    expect(screen.queryByRole('switch', { name: /Show a dot/ })).toBeNull();
  });

  it('turns the dot on, which shows while today has no observation', async () => {
    const { app } = open();
    click('Reminders');
    expect(vi.mocked(badge.updateAppBadge)).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole('switch', { name: /Show a dot/ }));
    await waitFor(() => {
      flush();
      expect(screen.getByRole('switch', { name: /Show a dot/ })).toHaveAttribute(
        'aria-checked',
        'true'
      );
    });
    expect(vi.mocked(badge.updateAppBadge)).toHaveBeenLastCalledWith(true);
    app.nav.openSettings();
    flush();
    expect(screen.getByRole('button', { name: /^Reminders/ })).toHaveTextContent('Badge on');
    app.nav.openSettings('reminders');
    flush();
    app.data.saveObservation({ date: today });
    flush();
    expect(vi.mocked(badge.updateAppBadge)).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole('switch', { name: /Show a dot/ }));
    flush();
    expect(screen.getByRole('switch', { name: /Show a dot/ })).toHaveAttribute(
      'aria-checked',
      'false'
    );
  });

  it('looks at the date each minute and when the app shows again', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    try {
      badge.enableBadge();
      const view = open(null);
      vi.mocked(badge.updateAppBadge).mockClear();
      vi.setSystemTime(new Date(Date.now() + 86_400_000));
      vi.advanceTimersByTime(60_000);
      flush();
      document.dispatchEvent(new Event('visibilitychange'));
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      flush();
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells when the permission is refused, and on Apple why it asks', async () => {
    pwa.ios = true;
    let answer: (value: NotificationPermission) => void = () => undefined;
    vi.stubGlobal('Notification', {
      permission: 'default',
      requestPermission: () =>
        new Promise<NotificationPermission>(resolve => {
          answer = resolve;
        }),
    });
    try {
      open('reminders');
      expect(screen.getByText(/the system asks for the permission/)).toBeInTheDocument();
      const toggle = screen.getByRole('switch', { name: /Show a dot/ });
      fireEvent.click(toggle);
      fireEvent.click(toggle);
      answer('denied');
      await waitFor(() => {
        flush();
        expect(screen.getByRole('alert')).toHaveTextContent('The permission was refused');
      });
    } finally {
      vi.unstubAllGlobals();
      pwa.ios = false;
    }
  });
});

describe('keyboard shortcuts', () => {
  afterEach(() => setShortcutsOn(true));

  it('lists the keys and turns them off', () => {
    open('shortcuts');
    const table = screen.getByRole('table');
    expect(within(table).getByText('Open the insights')).toBeInTheDocument();
    expect(within(table).getByText('Ctrl+S')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: /Use keyboard shortcuts/ }));
    flush();
    expect(screen.getByRole('switch', { name: /Use keyboard shortcuts/ })).toHaveAttribute(
      'aria-checked',
      'false'
    );
    press('1');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('keeps the choice in memory when the browser cannot save it', () => {
    const write = vi.spyOn(storage, 'writeStorage').mockReturnValue(false);
    setShortcutsOn(false);
    write.mockRestore();
    const { app } = open(null);
    press('2');
    expect(app.nav.tab()).toBe('today');
  });

  it('moves between the pages and the days', () => {
    const { app } = open(null);
    press('2');
    expect(app.nav.tab()).toBe('chart');
    press('3');
    expect(app.nav.tab()).toBe('calendar');
    press('4');
    expect(app.nav.tab()).toBe('insights');
    press('ArrowLeft');
    expect(app.nav.selected()).toBe(today);
    press('1');
    expect(app.nav.tab()).toBe('today');
    press('ArrowLeft');
    expect(app.nav.selected()).toBe(addDays(today, -1));
    press('ArrowRight');
    press('ArrowRight');
    expect(app.nav.selected()).toBe(today);
    press('ArrowLeft');
    press('t');
    expect(app.nav.selected()).toBe(today);
    app.nav.go('chart');
    flush();
    press('t');
    expect(app.nav.tab()).toBe('chart');
    press('a', { ctrlKey: true });
    press('?');
    expect(app.nav.settings()).toBe('shortcuts');
  });

  it('opens the log of the selected day, but not on a shared chart or in a dialog', () => {
    const { app } = open(null);
    press('n');
    expect(app.nav.logDate()).toBe(today);
    press('1');
    expect(app.nav.tab()).toBe('today');
    app.nav.closeLog();
    flush();
    const event = new KeyboardEvent('keydown', { key: 'n', cancelable: true });
    event.preventDefault();
    document.body.dispatchEvent(event);
    flush();
    expect(app.nav.logDate()).toBeNull();
  });

  it('opens no log on the shared chart', () => {
    localStorage.setItem(
      STORAGE_SHARED_CHART_KEY,
      serializeVaultDays([{ date: today, day: { stretch: '0' }, clock }])
    );
    const { app } = open(null);
    press('n');
    expect(app.nav.logDate()).toBeNull();
  });
});
