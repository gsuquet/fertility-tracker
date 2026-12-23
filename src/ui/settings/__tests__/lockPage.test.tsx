import { screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { closeLockedStorage } from '../../../utils/storage';
import { STORAGE_LOCK_KEY } from '../../../utils/storageKeys';
import { Shell } from '../../app/Shell';
import { renderWithApp } from '../../test/render';
import { installFakePasskeys, removeFakePasskeys } from '../../../test/fakePasskeys';

const openLockPage = () => {
  const view = renderWithApp(() => <Shell />);
  view.app.nav.openSettings('lock');
  flush();
  return view;
};

const turnOn = async (passcode: string, again = passcode) => {
  await userEvent.type(screen.getByLabelText('New passcode'), passcode);
  await userEvent.type(screen.getByLabelText('Passcode again'), again);
  await userEvent.click(screen.getByRole('button', { name: 'Turn on the app lock' }));
};

describe('LockPage', () => {
  afterEach(async () => {
    await closeLockedStorage();
    vi.restoreAllMocks();
  });

  it('shows the state of the lock on the settings home, and opens its page', async () => {
    const { app } = renderWithApp(() => <Shell />);
    app.nav.openSettings();
    flush();
    expect(screen.getByRole('button', { name: /App lock\s*Off/ })).toBeInTheDocument();
    await app.lock.turnOn('482913');
    flush();
    await userEvent.click(screen.getByRole('button', { name: /App lock\s*On/ }));
    flush();
    expect(app.nav.settings()).toBe('lock');
  });

  it('checks the passcode, then turns the lock on and off', async () => {
    const { app } = openLockPage();
    await turnOn('123');
    expect(screen.getByRole('alert')).toHaveTextContent('Use at least 6 characters.');
    await userEvent.clear(screen.getByLabelText('New passcode'));
    await userEvent.clear(screen.getByLabelText('Passcode again'));
    await turnOn('482913', '482914');
    expect(screen.getByRole('alert')).toHaveTextContent('The two passcodes are not the same.');
    await userEvent.clear(screen.getByLabelText('New passcode'));
    await userEvent.clear(screen.getByLabelText('Passcode again'));
    await turnOn('482913');
    await vi.waitFor(() => expect(app.lock.record()).not.toBeNull());
    flush();
    expect(screen.getByText(/The app lock is on/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: '1 minute in the background' }));
    expect(app.lock.record()?.after).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: 'Turn off the app lock' }));
    flush();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    flush();
    await userEvent.click(screen.getByRole('button', { name: 'Turn off the app lock' }));
    flush();
    await userEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Turn off' })
    );
    await vi.waitFor(() => expect(app.lock.record()).toBeNull());
    expect(localStorage.getItem(STORAGE_LOCK_KEY)).toBeNull();
  });

  it('says when the lock could not change', async () => {
    const { app } = openLockPage();
    const turnOnSpy = vi.spyOn(app.lock, 'turnOn').mockRejectedValue(new Error('full'));
    await turnOn('482913');
    await vi.waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('could not be changed')
    );
    turnOnSpy.mockRestore();
    await app.lock.turnOn('482913');
    flush();
    vi.spyOn(app.lock, 'turnOff').mockRejectedValue(new Error('full'));
    await userEvent.click(screen.getByRole('button', { name: 'Turn off the app lock' }));
    flush();
    await userEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Turn off' })
    );
    await vi.waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('could not be changed')
    );
  });

  it('locks now', async () => {
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    const { app } = openLockPage();
    await app.lock.turnOn('482913');
    flush();
    await userEvent.click(screen.getByRole('button', { name: 'Lock now' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it('offers no passkey on a device that cannot check the person', async () => {
    const { app } = openLockPage();
    await app.lock.turnOn('482913');
    flush();
    await Promise.resolve();
    flush();
    expect(screen.queryByRole('button', { name: 'Use Face ID or fingerprint' })).toBeNull();
  });

  it('adds Face ID or a fingerprint after the passcode, and removes it', async () => {
    installFakePasskeys();
    const { app } = openLockPage();
    await app.lock.turnOn('482913');
    flush();
    const turnOnButton = () => screen.getByRole('button', { name: 'Use Face ID or fingerprint' });
    await vi.waitFor(() => {
      flush();
      turnOnButton();
    });
    await userEvent.type(screen.getByLabelText('Your passcode'), '000000');
    await userEvent.click(turnOnButton());
    await vi.waitFor(() => expect(screen.getByText('Wrong passcode.')).toBeInTheDocument());
    expect(screen.getByLabelText('Your passcode')).toHaveValue('');
    installFakePasskeys({ refuse: true });
    await userEvent.type(screen.getByLabelText('Your passcode'), '482913');
    await userEvent.click(turnOnButton());
    await vi.waitFor(() =>
      expect(screen.getByText(/could not make a passkey/)).toBeInTheDocument()
    );
    installFakePasskeys();
    await userEvent.type(screen.getByLabelText('Your passcode'), '482913');
    await userEvent.click(turnOnButton());
    await vi.waitFor(() => {
      flush();
      expect(screen.getByText('Face ID or the fingerprint unlocks the app.')).toBeInTheDocument();
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'Stop using Face ID or fingerprint' })
    );
    flush();
    expect(app.lock.record()?.passkey).toBeUndefined();
    removeFakePasskeys();
  });
});
