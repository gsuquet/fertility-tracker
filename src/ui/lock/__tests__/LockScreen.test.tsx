import { render, screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { createLock } from '../../../domain/appLock';
import { STORAGE_LANGUAGE_KEY, STORAGE_LOCK_KEY } from '../../../utils/storageKeys';
import { LockScreen } from '../LockScreen';

const PASSCODE = '482913';

describe('LockScreen', () => {
  afterEach(() => vi.restoreAllMocks());

  it('unlocks with the passcode, and says when it is wrong', async () => {
    const { record } = await createLock(PASSCODE);
    const onUnlock = vi.fn(async () => undefined);
    render(() => <LockScreen record={record} onUnlock={onUnlock} />);
    flush();
    expect(
      screen.getByRole('heading', { name: 'Fertility tracker is locked' })
    ).toBeInTheDocument();
    const field = screen.getByLabelText('Passcode');
    await userEvent.type(field, '000000');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await vi.waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Wrong passcode. Try again.')
    );
    expect(field).toHaveValue('');
    expect(onUnlock).not.toHaveBeenCalled();
    await userEvent.type(field, `${PASSCODE}{Enter}`);
    await vi.waitFor(() => expect(onUnlock).toHaveBeenCalledOnce());
    expect(screen.getByRole('button', { name: 'Unlocking…' })).toBeDisabled();
  });

  it('speaks the language of the app', async () => {
    localStorage.setItem(STORAGE_LANGUAGE_KEY, 'fr');
    const { record } = await createLock(PASSCODE);
    render(() => <LockScreen record={record} onUnlock={async () => undefined} />);
    flush();
    expect(document.documentElement.lang).toBe('fr');
    expect(screen.getByRole('button', { name: 'Déverrouiller' })).toBeInTheDocument();
  });

  it('erases the device after a confirmation when the passcode is forgotten', async () => {
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    const { record } = await createLock(PASSCODE);
    localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(record));
    render(() => <LockScreen record={record} onUnlock={async () => undefined} />);
    flush();
    await userEvent.click(screen.getByRole('button', { name: 'Forgot the passcode?' }));
    flush();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Forgot the passcode?' }));
    flush();
    const dialog = screen.getByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erase' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(localStorage.getItem(STORAGE_LOCK_KEY)).toBeNull();
  });

  it('starts again when another tab turns the lock off or changes it', async () => {
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    const { record } = await createLock(PASSCODE);
    const { unmount } = render(() => (
      <LockScreen record={record} onUnlock={async () => undefined} />
    ));
    flush();
    const send = (key: string | null) =>
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: null }));
    send(STORAGE_LANGUAGE_KEY);
    expect(reload).not.toHaveBeenCalled();
    send(STORAGE_LOCK_KEY);
    send(null);
    expect(reload).toHaveBeenCalledTimes(2);
    unmount();
    send(STORAGE_LOCK_KEY);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
