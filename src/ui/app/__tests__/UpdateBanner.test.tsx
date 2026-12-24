import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { applyUpdate } from '../../../pwa/registerServiceWorker';
import { getTodayStr } from '../../../utils/dateUtils';
import * as storage from '../../../utils/storage';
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

describe('UpdateBanner', () => {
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
