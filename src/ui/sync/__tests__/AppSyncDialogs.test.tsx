import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import * as runner from '../../../sync/syncRunner';
import { createMemoryKeyStore, createRelayHarness } from '../../../test/relayHarness';
import { renderWithApp } from '../../test/render';
import { AppSyncDialogs } from '../AppSyncDialogs';

const until = (check: () => void) =>
  vi.waitFor(() => {
    flush();
    check();
  });

describe('AppSyncDialogs', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('opens the join of an invitation link, at the start and when the address changes', async () => {
    window.history.replaceState(null, '', '/#invite=bad');
    const harness = createRelayHarness();
    renderWithApp(
      () => <AppSyncDialogs />,
      {},
      async () => ({
        relay: harness.relay,
        keyStore: createMemoryKeyStore(),
        runner,
      })
    );
    expect(window.location.hash).toBe('');
    const join = () => screen.getByRole('dialog', { name: 'Join a synced chart' });
    await until(() => expect(within(join()).getByRole('alert')).toHaveTextContent('not valid'));
    fireEvent.click(within(join()).getByRole('button', { name: 'Close' }));
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    window.history.replaceState(null, '', '/#chart');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    window.history.replaceState(null, '', '/#invite=again');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    flush();
    expect(join()).toBeInTheDocument();
  });

  it('shows the welcome of a first visit after the join', () => {
    window.history.replaceState(null, '', '/#invite=bad');
    renderWithApp(() => <AppSyncDialogs />, {}, undefined, true);
    const join = screen.getByRole('dialog', { name: 'Join a synced chart' });
    fireEvent.click(within(join).getByRole('button', { name: 'Cancel' }));
    flush();
    expect(screen.getByRole('dialog', { name: 'Welcome' })).toBeInTheDocument();
  });

  it('asks before the sync deletes days', async () => {
    const harness = createRelayHarness();
    const answers: boolean[] = [];
    const ask = async (input: runner.RunInput) => {
      answers.push(await input.confirmDeletions(['a', 'b', 'c']));
      return { status: 'off' as const };
    };
    const keyStore = createMemoryKeyStore();
    const { app } = renderWithApp(
      () => <AppSyncDialogs />,
      {},
      async () => ({
        relay: harness.relay,
        keyStore,
        runner: { ...runner, runSync: ask },
      })
    );
    await until(() => screen.getByRole('alertdialog'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('The sync deletes 3 days');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    flush();
    await until(() => expect(answers).toEqual([true]));
    void app.sync.syncNow();
    await until(() => screen.getByRole('alertdialog'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    flush();
    await until(() => expect(answers).toEqual([true, false]));
  });
});
