import { screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { takeSnapshot } from '../../../domain/autoBackup';
import { encryptBackup } from '../../../domain/encryptedBackup';
import type { Observation } from '../../../types/crms';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { downloadBackupFile } from '../../../utils/exportUtils';
import { STORAGE_SNAPSHOTS_KEY } from '../../../utils/storageKeys';
import { Shell } from '../../app/Shell';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';

vi.mock('../../../utils/exportUtils', async original => ({
  ...(await original<object>()),
  downloadBackupFile: vi.fn(),
}));
vi.mock('../../../domain/encryptedBackup', async original => ({
  ...(await original<object>()),
  encryptBackup: vi.fn(),
}));

const today = getTodayStr();
const days = [
  { id: 'a', date: addDays(today, -1), bleeding: 'H' as const },
  { id: 'b', date: today, stretch: '0' as const },
];

const until = (check: () => void) =>
  vi.waitFor(() => {
    flush();
    check();
  });
const openBackup = () => {
  const view = renderWithApp(
    () => <Shell />,
    {},
    // Without the sync code, the device counts as a device that does not sync
    () => Promise.reject(new Error('offline'))
  );
  view.app.nav.openSettings('backup');
  flush();
  return view;
};
const download = () => screen.getByRole('button', { name: 'Download backup' });
const type = async (label: string, text: string) => {
  await userEvent.clear(screen.getByLabelText(label));
  if (text) await userEvent.type(screen.getByLabelText(label), text);
  flush();
};

describe('BackupPage', () => {
  beforeEach(() => {
    vi.mocked(downloadBackupFile).mockReset();
    vi.mocked(encryptBackup).mockReset();
  });

  it('downloads a plain backup file and records the date', async () => {
    storeObservations(days);
    const { app } = openBackup();
    expect(screen.getByText('No backup file yet.')).toBeInTheDocument();
    await userEvent.click(download());
    flush();
    expect(downloadBackupFile).toHaveBeenCalledWith(app.data.exportDataJson());
    expect(app.data.lastBackupDate()).toBe(today);
    expect(screen.getByText('Last backup file today.')).toBeInTheDocument();
    expect(screen.getByText('Backup saved')).toBeInTheDocument();
  });

  it('checks the password, then downloads an encrypted file', async () => {
    vi.mocked(encryptBackup).mockResolvedValue('locked');
    storeObservations(days);
    openBackup();
    await userEvent.click(screen.getByRole('switch', { name: /Protect with a password/ }));
    flush();
    await type('Password', 'short');
    await userEvent.click(download());
    flush();
    expect(screen.getByRole('alert')).toHaveTextContent('Use at least 12 characters.');
    await type('Password', 'a long password');
    await type('Password again', 'another one!!');
    await userEvent.click(download());
    flush();
    expect(screen.getByRole('alert')).toHaveTextContent('The two passwords differ.');
    await type('Password again', 'a long password');
    await userEvent.click(download());
    await vi.waitFor(() => expect(downloadBackupFile).toHaveBeenCalledWith('locked', true));
    flush();
    expect(screen.getByRole('alert')).toHaveTextContent('');
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });

  it('says when the encryption fails, and clears the error when the password goes off', async () => {
    let fail!: (error: Error) => void;
    vi.mocked(encryptBackup).mockReturnValue(new Promise((_, reject) => (fail = reject)));
    storeObservations(days);
    openBackup();
    await userEvent.click(screen.getByRole('switch', { name: /Protect with a password/ }));
    flush();
    await type('Password', 'a long password');
    await type('Password again', 'a long password');
    await userEvent.click(download());
    flush();
    expect(screen.getByRole('button', { name: 'Encrypting…' })).toBeDisabled();
    fail(new Error('no crypto'));
    await vi.waitFor(() => {
      flush();
      expect(screen.getByRole('alert')).toHaveTextContent('could not be encrypted');
    });
    expect(download()).toBeEnabled();
    expect(downloadBackupFile).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('switch', { name: /Protect with a password/ }));
    flush();
    expect(screen.getByRole('alert')).toHaveTextContent('');
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  it('turns the automatic backups off and on, and changes how often', async () => {
    const { app } = openBackup();
    expect(screen.getByText(/No copy yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Every month' }));
    flush();
    expect(app.backups.settings().every).toBe(30);
    await userEvent.click(screen.getByRole('switch', { name: /Keep copies/ }));
    flush();
    expect(app.backups.settings().on).toBe(false);
    expect(screen.queryByRole('radio', { name: 'Every month' })).toBeNull();
  });

  it('restores a recent copy after a confirmation, with undo', async () => {
    const copy = takeSnapshot(
      [{ ...days[0], modifiers: [], symptoms: [], cycleDay: 1 } as unknown as Observation],
      addDays(today, -3)
    );
    localStorage.setItem(STORAGE_SNAPSHOTS_KEY, JSON.stringify([copy]));
    storeObservations(days);
    const { app } = openBackup();
    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list).getByText('1 observation · 3 days ago')).toBeInTheDocument();
    const restore = within(list).getByRole('button', { name: /Restore the copy from/ });
    await userEvent.click(restore);
    await until(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await userEvent.click(restore);
    await until(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument());
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('replaced by this copy (1 observation)');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await until(() => expect(app.data.observations().map(o => o.date)).toEqual([days[0]?.date]));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    flush();
    expect(app.data.observations()).toHaveLength(2);
  });
});
