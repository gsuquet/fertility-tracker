import { fireEvent, screen, waitFor, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import {
  STORAGE_LAST_BACKUP_KEY,
  STORAGE_LAST_SYNC_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SNAPSHOTS_KEY,
  STORAGE_UNDO_KEY,
} from '../../../utils/storageKeys';
import { Shell } from '../../app/Shell';
import type { SettingsPage } from '../../state/nav';
import { storeObservations } from '../../test/data';
import { en } from '../../i18n/en';
import { renderWithApp } from '../../test/render';
import { Choices, Toggle } from '../rows';

const today = getTodayStr();
const days = [
  { id: 'a', date: addDays(today, -2), bleeding: 'H' as const },
  { id: 'b', date: addDays(today, -1), stretch: '0' as const },
];

const openSettings = (page: SettingsPage = 'home', load?: Parameters<typeof renderWithApp>[2]) => {
  const view = renderWithApp(() => <Shell />, {}, load);
  view.app.nav.openSettings(page);
  flush();
  return view;
};
const status = () => screen.getByText(/safe|backup|Time to|Nothing/, { selector: 'strong' });

describe('Settings', () => {
  it('says there is nothing to back up on an empty chart', () => {
    openSettings();
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(status()).toHaveTextContent('Nothing to back up yet');
    expect(screen.queryByRole('button', { name: 'Delete all data' })).toBeNull();
  });

  it('asks for a first backup and opens the backup page', async () => {
    storeObservations(days);
    const { app } = openSettings();
    expect(status()).toHaveTextContent('No backup yet');
    await userEvent.click(screen.getAllByRole('button', { name: 'Back up' })[0] as HTMLElement);
    flush();
    expect(app.nav.settings()).toBe('backup');
  });

  it('says when a backup is due', () => {
    storeObservations(days);
    localStorage.setItem(STORAGE_LAST_BACKUP_KEY, addDays(today, -40));
    openSettings();
    expect(status()).toHaveTextContent('Time to back up');
    expect(screen.getByText('Your last copy is from 40 days ago.')).toBeInTheDocument();
  });

  it('tells a recent backup from a recent sync', () => {
    storeObservations(days);
    localStorage.setItem(STORAGE_LAST_BACKUP_KEY, today);
    openSettings();
    expect(status()).toHaveTextContent('Your data is safe');
    expect(screen.getByText('Last backup today.')).toBeInTheDocument();
  });

  it('says the devices synced yesterday', () => {
    storeObservations(days);
    localStorage.setItem(STORAGE_LAST_BACKUP_KEY, addDays(today, -3));
    localStorage.setItem(STORAGE_LAST_SYNC_KEY, addDays(today, -1));
    openSettings();
    expect(screen.getByText('Synced with your devices yesterday.')).toBeInTheDocument();
  });

  it('opens each page from its row and comes back', async () => {
    const { app } = openSettings();
    const rows = {
      'Back up': 'backup',
      Restore: 'restore',
      'Print or share': 'export',
      'My devices': 'devices',
      Partner: 'partner',
      'Keyboard shortcuts': 'shortcuts',
      'About and release notes': 'about',
    };
    for (const [name, page] of Object.entries(rows)) {
      app.nav.openSettings();
      flush();
      await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
      flush();
      expect(app.nav.settings()).toBe(page);
    }
    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('heading')).toHaveTextContent('About');
    await userEvent.click(within(banner).getByRole('button', { name: 'Back' }));
    flush();
    expect(app.nav.settings()).toBe('home');
    await userEvent.click(within(banner).getByRole('button', { name: 'Back' }));
    flush();
    expect(app.nav.settings()).toBeNull();
    expect(within(banner).getByRole('img', { name: /./ })).toBeInTheDocument();
  });

  it('opens the guide', async () => {
    const { app } = openSettings();
    await userEvent.click(screen.getByRole('button', { name: /^Guide to the stamps/ }));
    flush();
    expect(app.nav.guide()).toBe('all');
  });

  it('changes the language', async () => {
    const { app } = openSettings();
    expect(screen.getByRole('button', { name: /^Language/ })).toHaveTextContent('English');
    await userEvent.click(screen.getByRole('button', { name: /^Language/ }));
    flush();
    await userEvent.click(screen.getByRole('radio', { name: 'Français' }));
    flush();
    expect(app.i18n.language()).toBe('fr');
    expect(screen.getByRole('radio', { name: 'Français' })).toBeChecked();
  });

  it('changes the theme', async () => {
    const { app } = openSettings();
    await userEvent.click(screen.getByRole('button', { name: /^Theme/ }));
    flush();
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    flush();
    expect(app.theme.choice()).toBe('dark');
    app.nav.openSettings();
    flush();
    expect(screen.getByRole('button', { name: /^Theme/ })).toHaveTextContent('Dark');
  });

  it('shows the version and the notes of this release', () => {
    openSettings('about');
    expect(screen.getByText(/^Version \d/)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(en.settings.releaseNotes.length);
    expect(screen.getByRole('link', { name: 'Source code' })).toHaveAttribute(
      'href',
      'https://github.com/gsuquet/fertility-tracker'
    );
  });

  it('deletes all data after a confirmation, with undo', async () => {
    storeObservations(days);
    // Without the sync code, the device counts as a device that does not sync
    const { app } = openSettings('home', () => Promise.reject(new Error('offline')));
    await userEvent.click(screen.getByRole('button', { name: 'Delete all data' }));
    await waitFor(() => screen.getByRole('alertdialog'));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Delete all data' }));
    await waitFor(() => screen.getByRole('alertdialog'));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('All 2 observations');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete all' }));
    await waitFor(() => expect(app.data.observations()).toHaveLength(0));
    // The automatic copies go too, so the device keeps no copy of the chart
    expect(app.backups.snapshots()).toEqual([]);
    expect(localStorage.getItem(STORAGE_SNAPSHOTS_KEY)).toBeNull();
    expect(localStorage.getItem(STORAGE_UNDO_KEY)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    flush();
    expect(app.data.observations()).toHaveLength(2);
  });

  it('erases this device after a confirmation, then starts again', async () => {
    storeObservations(days);
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    openSettings();
    await userEvent.click(screen.getByRole('button', { name: 'Erase this device' }));
    flush();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Erase this device' }));
    flush();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('without undo');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erase' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(localStorage.getItem(STORAGE_OBSERVATIONS_KEY)).toBeNull();
    vi.restoreAllMocks();
  });
});

describe('Toggle', () => {
  it('switches on and off', () => {
    const [on, setOn] = createSignal(false);
    renderWithApp(() => <Toggle label="Auto" hint="Every week" checked={on()} onChange={setOn} />);
    const toggle = screen.getByRole('switch', { name: /Auto/ });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    flush();
    expect(toggle).toHaveAttribute('aria-checked', 'true');
  });
});

describe('Choices', () => {
  it('shows a hint under a choice', () => {
    renderWithApp(() => (
      <Choices
        name="every"
        label="Every"
        options={[{ value: '7', label: 'Week', hint: 'Seven days' }]}
        value="7"
        onChange={() => undefined}
      />
    ));
    expect(screen.getByRole('radio', { name: /Week/ })).toBeChecked();
    expect(screen.getByText('Seven days')).toBeInTheDocument();
  });
});
