import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { applyUpdate, isUpdateReady, subscribeToUpdate } from '../../../pwa/registerServiceWorker';
import * as storage from '../../../utils/storage';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { downloadBackupFile } from '../../../utils/exportUtils';
import {
  STORAGE_BACKUP_REMINDER_START_KEY,
  STORAGE_LAST_BACKUP_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_RECOVERY_KEY,
} from '../../../utils/storageKeys';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Notices } from '../Notices';

vi.mock('../../../utils/exportUtils', async original => ({
  ...(await original<object>()),
  downloadBackupFile: vi.fn(),
}));
const update = vi.hoisted(() => ({ ready: false, listener: (): void => undefined }));
vi.mock('../../../pwa/registerServiceWorker', () => ({
  isUpdateReady: vi.fn(() => update.ready),
  subscribeToUpdate: vi.fn((listener: () => void) => {
    update.listener = listener;
    return () => undefined;
  }),
  applyUpdate: vi.fn(),
}));

const today = getTodayStr();
/** One good day and `count` records without a date. */
const storeBroken = (count: number) => {
  storeObservations([{ id: 'a', date: today }]);
  const stored = JSON.parse(localStorage.getItem(STORAGE_OBSERVATIONS_KEY) as string);
  const broken = Array.from({ length: count }, () => ({ date: 5 }));
  localStorage.setItem(STORAGE_OBSERVATIONS_KEY, JSON.stringify([...stored, ...broken]));
};
const click = (name: string, where: HTMLElement = document.body) => {
  fireEvent.click(within(where).getByRole('button', { name }));
  flush();
};

describe('Notices', () => {
  beforeEach(() => {
    update.ready = false;
    vi.mocked(downloadBackupFile).mockReset();
  });

  it('shows nothing for a chart without trouble', () => {
    const { container } = renderWithApp(() => <Notices />);
    expect(container).toBeEmptyDOMElement();
    expect(subscribeToUpdate).toHaveBeenCalled();
  });

  it('downloads the unreadable data, and deletes the copy after a question', () => {
    localStorage.setItem(STORAGE_OBSERVATIONS_KEY, '{broken');
    const createObjectURL = vi.fn(() => 'blob:x');
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderWithApp(() => <Notices />);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be read. The app keeps a copy');
    click('Download the unreadable data');
    expect(createObjectURL).toHaveBeenCalled();
    expect(linkClick).toHaveBeenCalled();
    click('Delete the copy');
    click('Cancel', screen.getByRole('alertdialog'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    click('Delete the copy');
    click('Delete the copy', screen.getByRole('alertdialog'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(localStorage.getItem(STORAGE_RECOVERY_KEY)).toBeNull();
  });

  it('only closes when no copy could be kept', () => {
    localStorage.setItem(STORAGE_OBSERVATIONS_KEY, '{broken');
    vi.spyOn(storage, 'writeStorage').mockReturnValue(false);
    renderWithApp(() => <Notices />);
    expect(screen.getByRole('alert')).toHaveTextContent('could not keep a copy');
    click('Close');
    expect(screen.queryByRole('alert')).toBeNull();
    vi.mocked(storage.writeStorage).mockRestore();
  });

  it('counts the records that could not be read', () => {
    storeBroken(1);
    renderWithApp(() => <Notices />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      '1 saved record could not be read. The app'
    );
  });

  it('counts the records when no copy could be kept', () => {
    storeBroken(2);
    vi.spyOn(storage, 'writeStorage').mockReturnValue(false);
    renderWithApp(() => <Notices />);
    expect(screen.getByRole('alert')).toHaveTextContent('2 saved records could not be read, and');
    vi.mocked(storage.writeStorage).mockRestore();
  });

  it('asks for a backup when the browser refused a save', () => {
    const { app } = renderWithApp(() => <Notices />);
    vi.spyOn(storage, 'writeStorage').mockReturnValue(false);
    app.data.saveObservation({ date: today });
    flush();
    vi.mocked(storage.writeStorage).mockRestore();
    expect(screen.getByRole('alert')).toHaveTextContent('could not save your observations');
    expect(screen.queryByRole('note')).toBeNull();
    click('Back up now');
    expect(downloadBackupFile).toHaveBeenCalledWith(app.data.exportDataJson());
  });

  it('reminds of a backup that never was, then of an old one, and waits after Later', () => {
    storeObservations([{ id: 'a', date: today }]);
    localStorage.setItem(STORAGE_BACKUP_REMINDER_START_KEY, addDays(today, -40));
    const first = renderWithApp(() => <Notices />);
    expect(screen.getByRole('note')).toHaveTextContent('You have no backup');
    click('Back up now');
    expect(downloadBackupFile).toHaveBeenCalled();
    expect(screen.queryByRole('note')).toBeNull();
    first.unmount();
    localStorage.setItem(STORAGE_LAST_BACKUP_KEY, addDays(today, -31));
    renderWithApp(() => <Notices />);
    expect(screen.getByRole('note')).toHaveTextContent('more than 30 days old');
    click('Later');
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('offers a new version, at the start and when it comes', () => {
    update.ready = true;
    const first = renderWithApp(() => <Notices />);
    expect(screen.getByRole('status')).toHaveTextContent('A new version is ready.');
    click('Reload');
    expect(applyUpdate).toHaveBeenCalled();
    first.unmount();
    update.ready = false;
    renderWithApp(() => <Notices />);
    expect(screen.queryByRole('status')).toBeNull();
    update.ready = true;
    update.listener();
    flush();
    expect(isUpdateReady).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
