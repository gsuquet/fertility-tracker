import { screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { openKeyStore } from '../../../sync/keyStore';
import * as runner from '../../../sync/syncRunner';
import { createRelayHarness } from '../../../test/relayHarness';
import { closeLockedStorage } from '../../../utils/storage';
import { STORAGE_LOCK_KEY } from '../../../utils/storageKeys';
import { Shell } from '../../app/Shell';
import { renderWithApp } from '../../test/render';

const load = async () => ({
  relay: createRelayHarness().relay,
  keyStore: openKeyStore(undefined),
  runner,
});

const openLockPage = () => {
  const view = renderWithApp(() => <Shell />, {}, load);
  view.app.nav.openSettings('lock');
  flush();
  return view;
};

const turnOn = async (passcode: string, again = passcode) => {
  await userEvent.type(screen.getByLabelText('New passcode'), passcode);
  await userEvent.type(screen.getByLabelText('Passcode again'), again);
  await userEvent.click(screen.getByRole('button', { name: 'Turn on the app lock' }));
};

const PASSCODE = '482913740615';

describe('LockPage', () => {
  afterEach(async () => {
    await closeLockedStorage();
    vi.restoreAllMocks();
  });

  it('shows the state of the lock on the settings home, and opens its page', async () => {
    const { app } = renderWithApp(() => <Shell />, {}, load);
    app.nav.openSettings();
    flush();
    expect(screen.getByRole('button', { name: /App lock\s*Off/ })).toBeInTheDocument();
    await app.lock.turnOn(PASSCODE);
    flush();
    await userEvent.click(screen.getByRole('button', { name: /App lock\s*On/ }));
    flush();
    expect(app.nav.settings()).toBe('lock');
  });

  it('checks the passcode, then turns the lock on and off', async () => {
    const { app } = openLockPage();
    await turnOn('123');
    expect(screen.getByRole('alert')).toHaveTextContent('Use at least 12 characters.');
    await userEvent.clear(screen.getByLabelText('New passcode'));
    await userEvent.clear(screen.getByLabelText('Passcode again'));
    await turnOn('123456789012');
    expect(screen.getByRole('alert')).toHaveTextContent('too easy to guess');
    await userEvent.clear(screen.getByLabelText('New passcode'));
    await userEvent.clear(screen.getByLabelText('Passcode again'));
    await turnOn(PASSCODE, '482913740616');
    expect(screen.getByRole('alert')).toHaveTextContent('The two passcodes are not the same.');
    await userEvent.clear(screen.getByLabelText('New passcode'));
    await userEvent.clear(screen.getByLabelText('Passcode again'));
    await turnOn(PASSCODE);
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
    await turnOn(PASSCODE);
    await vi.waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('could not be changed')
    );
    turnOnSpy.mockRestore();
    await app.lock.turnOn(PASSCODE);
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
    await app.lock.turnOn(PASSCODE);
    flush();
    await userEvent.click(screen.getByRole('button', { name: 'Lock now' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });
});
