import { screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { serializeVaultDays } from '../../../domain/sync/vaultContent';
import { serializeObservations } from '../../../domain/storageFormat';
import { getTodayStr } from '../../../utils/dateUtils';
import { STORAGE_HAS_SEEN_WELCOME_KEY, STORAGE_SHARED_CHART_KEY } from '../../../utils/storageKeys';
import { renderWithApp } from '../../test/render';
import { Shell } from '../Shell';

type Consumer = (params: { targetURL?: string; files?: { getFile(): Promise<File> }[] }) => void;
let consumer: Consumer | undefined;
const today = getTodayStr();

const visit = (path: string) => window.history.replaceState(null, '', path);
const launch = (params: Parameters<Consumer>[0]) => {
  consumer?.(params);
  flush();
};
const shortcut = (name: string) =>
  launch({ targetURL: `${window.location.origin}/?shortcut=${name}` });
const file = (text: string) =>
  launch({ files: [{ getFile: async () => new File([text], 'b.ftbackup') }] });

describe('launches from the app icon and from a file', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'launchQueue', {
      configurable: true,
      value: { setConsumer: (fn: Consumer) => (consumer = fn) },
    });
  });
  afterEach(() => {
    visit('/');
    Reflect.deleteProperty(window, 'launchQueue');
    consumer = undefined;
  });

  it('opens the log of today, and clears the address', () => {
    visit('/next.html?shortcut=log&restore=file');
    const { app } = renderWithApp(() => <Shell />);
    expect(app.nav.logDate()).toBe(today);
    expect(window.location.search).toBe('');
    app.nav.select('2026-01-01');
    shortcut('log');
    expect(app.nav.logDate()).toBe(today);
  });

  it('opens the chart, and Today from the window that is open', () => {
    visit('/?shortcut=chart');
    const { app } = renderWithApp(() => <Shell />);
    expect(app.nav.tab()).toBe('chart');
    shortcut('log');
    expect(app.nav.tab()).toBe('today');
    launch({ targetURL: `${window.location.origin}/?shortcut=other` });
    launch({});
    expect(app.nav.tab()).toBe('today');
  });

  it('waits for the welcome, and keeps the shared chart as it is', () => {
    visit('/?shortcut=log');
    const first = renderWithApp(() => <Shell />, {}, undefined, true);
    expect(first.app.nav.logDate()).toBeNull();
    first.unmount();
    localStorage.setItem(STORAGE_HAS_SEEN_WELCOME_KEY, 'true');
    localStorage.setItem(
      STORAGE_SHARED_CHART_KEY,
      serializeVaultDays([
        { date: today, day: { stretch: '0' }, clock: { time: 1, counter: 0, member: 'm' } },
      ])
    );
    const { app } = renderWithApp(() => <Shell />);
    shortcut('log');
    expect(app.nav.logDate()).toBeNull();
  });

  it('restores a backup file opened with the app', async () => {
    const { app } = renderWithApp(() => <Shell />);
    file(serializeObservations([{ id: 'a', date: today, bleeding: 'H' }] as never));
    await waitFor(() => {
      flush();
      expect(app.nav.settings()).toBe('restore');
      expect(screen.getByRole('button', { name: /^Restore/ })).toBeInTheDocument();
    });
    expect(app.nav.launched()).toBeNull();
  });

  it('says when the opened file cannot be read', async () => {
    renderWithApp(() => <Shell />);
    launch({
      files: [{ getFile: async () => Promise.reject(new Error('gone')) }],
    });
    await waitFor(() => {
      flush();
      expect(screen.getByRole('alert')).toHaveTextContent(/./);
    });
  });
});
