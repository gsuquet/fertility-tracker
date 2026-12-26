import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import * as storage from '../../../utils/storage';
import { storeDemo, storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Shell } from '../Shell';

const update = vi.hoisted(() => ({ ready: false }));
vi.mock('../../../pwa/registerServiceWorker', () => ({
  isUpdateReady: () => update.ready,
  subscribeToUpdate: () => () => undefined,
  applyUpdate: vi.fn(),
}));

const TEXT = 'Today is not logged yet.';
const today = getTodayStr();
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
const storeYesterday = () => storeObservations([{ id: 'a', date: addDays(today, -1) }]);

describe('LogBanner', () => {
  beforeEach(() => {
    update.ready = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows on each main screen, outside the part that scrolls, and not in Settings', () => {
    storeYesterday();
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

  it('opens the form of today, and goes away once today is saved', () => {
    storeYesterday();
    const { app } = start();
    app.nav.select(addDays(today, -1));
    click('Log now');
    expect(app.nav.logDate()).toBe(today);
    app.nav.closeLog();
    app.data.saveObservation({ date: today });
    flush();
    expect(banner()).toBeNull();
  });

  it('stays closed for the day, and comes back on the next day', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 26, 23, 58) });
    storeObservations([{ id: 'a', date: '2026-12-25' }]);
    start();
    click('Close the reminder to log today');
    expect(banner()).toBeNull();
    vi.advanceTimersByTime(3 * 60_000);
    flush();
    expect(banner()).toBeInTheDocument();
  });

  it('shows nothing before the first observation of the person', () => {
    start();
    expect(banner()).toBeNull();
  });

  it('shows nothing when today is logged', () => {
    storeDemo();
    start();
    expect(banner()).toBeNull();
  });

  it('leaves its place to a new version, until that message is closed', () => {
    update.ready = true;
    storeYesterday();
    start();
    expect(banner()).toBeNull();
    click('Close the update message');
    expect(banner()).toBeInTheDocument();
  });

  it('waits while a save failed', () => {
    storeYesterday();
    const { app } = start();
    vi.spyOn(storage, 'writeStorage').mockReturnValue(false);
    app.data.saveObservation({ date: addDays(today, -2) });
    flush();
    vi.mocked(storage.writeStorage).mockRestore();
    expect(banner()).toBeNull();
  });
});
