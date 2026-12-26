import { fireEvent, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { applyUpdate } from '../../../pwa/registerServiceWorker';
import { VaultError } from '../../../sync/deviceVault';
import { getTodayStr } from '../../../utils/dateUtils';
import { signInAgain } from '../../../utils/signIn';
import * as storage from '../../../utils/storage';
import type { App } from '../context';
import { renderWithApp } from '../../test/render';
import { Shell } from '../Shell';

const update = vi.hoisted(() => ({ ready: false, listeners: new Set<() => void>() }));
vi.mock('../../../pwa/registerServiceWorker', () => ({
  isUpdateReady: () => update.ready,
  subscribeToUpdate: (listener: () => void) => {
    update.listeners.add(listener);
    return () => update.listeners.delete(listener);
  },
  applyUpdate: vi.fn(),
}));

vi.mock('../../../utils/signIn', async original => ({
  ...(await original<object>()),
  signInAgain: vi.fn(),
}));

const TEXT = 'A new version is ready.';
const banner = () => screen.queryByText(TEXT);
const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
};
const start = () => {
  const result = renderWithApp(() => <Shell />);
  flush();
  return result;
};

describe('the banner of a new version', () => {
  beforeEach(() => {
    update.ready = false;
    vi.mocked(applyUpdate).mockReset();
  });

  it('comes when a new version is ready, and reloads', () => {
    start();
    expect(banner()).toBeNull();
    update.ready = true;
    for (const listener of update.listeners) listener();
    flush();
    expect(banner()).toBeInTheDocument();
    click('Reload');
    expect(applyUpdate).toHaveBeenCalledOnce();
  });

  it('shows on each main screen, outside the part that scrolls, and not in Settings', () => {
    update.ready = true;
    const { app } = start();
    for (const tab of ['today', 'chart', 'calendar', 'insights'] as const) {
      app.nav.go(tab);
      flush();
      expect(banner()).toBeInTheDocument();
      expect(within(screen.getByRole('main')).queryByText(TEXT)).toBeNull();
    }
    app.nav.openSettings();
    flush();
    expect(banner()).toBeNull();
  });

  it('starts each page at its top', () => {
    const { app } = start();
    const main = screen.getByRole('main');
    for (const open of [
      () => app.nav.openSettings(),
      () => app.nav.openSettings('about'),
      () => app.nav.go('insights'),
    ]) {
      main.scrollTop = 200;
      open();
      flush();
      expect(main.scrollTop).toBe(0);
    }
  });

  it('stays closed after its close button', () => {
    update.ready = true;
    const { app } = start();
    click('Close the update message');
    expect(banner()).toBeNull();
    app.nav.go('chart');
    flush();
    expect(banner()).toBeNull();
  });

  it('waits while a save failed, because a reload loses the changes', () => {
    update.ready = true;
    const { app } = start();
    vi.spyOn(storage, 'writeStorage').mockReturnValue(false);
    app.data.saveObservation({ date: getTodayStr() });
    flush();
    vi.mocked(storage.writeStorage).mockRestore();
    expect(screen.getByRole('alert')).toHaveTextContent('could not save your observations');
    expect(banner()).toBeNull();
  });
});

describe('the banner of an expired sign-in', () => {
  const EXPIRED = 'Sign in again to sync.';
  const expired = () => screen.queryByText(EXPIRED);
  const expiry = new VaultError('relay', { status: 302, error: 'signIn' });
  /** The app with a sync that ended with this error. */
  const startWith = (error: VaultError | null, synced = true) => {
    const [hasRecord] = createSignal<boolean | null>(synced);
    const [lastError, setLastError] = createSignal(error);
    const [lastSyncedAt, setLastSyncedAt] = createSignal(Date.now());
    const base = renderWithApp(() => null);
    const sync: App['sync'] = {
      ...base.app.sync,
      hasRecord,
      lastError,
      lastSyncedAt,
    };
    base.unmount();
    const { app } = renderWithApp(() => <Shell />, { sync });
    flush();
    return { app, setLastError, setLastSyncedAt };
  };

  beforeEach(() => {
    update.ready = false;
    vi.mocked(signInAgain).mockReset();
  });

  it('opens the sign-in page from each main screen, and not from Settings', () => {
    const { app } = startWith(expiry);
    for (const tab of ['today', 'chart', 'calendar', 'insights'] as const) {
      app.nav.go(tab);
      flush();
      expect(expired()).toBeInTheDocument();
    }
    click('Sign in');
    expect(signInAgain).toHaveBeenCalledExactlyOnceWith();
    app.nav.openSettings();
    flush();
    expect(expired()).toBeNull();
  });

  it('shows nothing for another failure, or on a device without sync', () => {
    startWith(new VaultError('relay', { status: 0 }));
    expect(expired()).toBeNull();
    startWith(expiry, false);
    expect(expired()).toBeNull();
  });

  it('stays closed with the dot on the gear, until the sign-in expires after another sync', () => {
    const { setLastError, setLastSyncedAt } = startWith(expiry);
    click('Close the sign-in message');
    expect(expired()).toBeNull();
    expect(screen.getByRole('button', { name: 'Settings, needs attention' })).toBeInTheDocument();
    setLastError(null);
    setLastSyncedAt(time => time + 1);
    flush();
    expect(expired()).toBeNull();
    setLastError(expiry);
    flush();
    expect(expired()).toBeInTheDocument();
  });

  it('comes before a new version', () => {
    update.ready = true;
    startWith(expiry);
    expect(expired()).toBeInTheDocument();
    expect(banner()).toBeNull();
    click('Close the sign-in message');
    expect(banner()).toBeInTheDocument();
  });
});
