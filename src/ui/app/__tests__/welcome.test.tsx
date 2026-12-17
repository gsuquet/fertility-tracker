import { fireEvent, screen, waitFor, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import * as runner from '../../../sync/syncRunner';
import { createMemoryKeyStore, createRelayHarness } from '../../../test/relayHarness';
import { getTodayStr } from '../../../utils/dateUtils';
import { STORAGE_HAS_SEEN_WELCOME_KEY } from '../../../utils/storageKeys';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Welcome } from '../Welcome';

const noRecord = async () => ({
  relay: createRelayHarness().relay,
  keyStore: createMemoryKeyStore(),
  runner,
});
const never = () => new Promise<never>(() => undefined);
const click = (name: string) => {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
  flush();
};
const open = (load: typeof noRecord | typeof never = never) =>
  renderWithApp(() => <Welcome />, {}, load, true);

describe('Welcome', () => {
  it('goes through the steps, and closes for good with Skip', () => {
    const first = open();
    expect(screen.getByRole('dialog', { name: 'Welcome' })).toHaveTextContent(
      'Your chart stays on this device'
    );
    expect(screen.queryByRole('button', { name: 'Previous' })).toBeNull();
    click('Next');
    expect(screen.getByRole('dialog')).toHaveTextContent('Red stamp, bleeding');
    click('Next');
    expect(screen.getByRole('dialog')).toHaveTextContent('Start charting');
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    click('Previous');
    expect(screen.getByRole('button', { name: 'Step 2' })).toHaveAttribute('aria-current', 'step');
    click('Step 1');
    expect(screen.getByRole('dialog')).toHaveTextContent('Not a medical device');
    click('Skip');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(STORAGE_HAS_SEEN_WELCOME_KEY)).toBe('true');
    first.unmount();
    renderWithApp(() => <Welcome />, {}, never, true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes with Escape', () => {
    open();
    fireEvent(screen.getByRole('dialog'), new Event('cancel'));
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('starts with demo cycles on a device without sync', async () => {
    const { app } = open(noRecord);
    click('Step 3');
    await waitFor(() => {
      flush();
      expect(screen.getByRole('button', { name: 'Explore demo cycles' })).toBeInTheDocument();
    });
    click('Explore demo cycles');
    expect(app.data.observations().length).toBeGreaterThan(20);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the demo away from a chart, and opens the restore', async () => {
    storeObservations([{ id: 'mine', date: getTodayStr() }]);
    const { app } = open(noRecord);
    click('Step 3');
    await waitFor(() => expect(app.sync.hasRecord()).toBe(false));
    flush();
    expect(screen.queryByRole('button', { name: 'Explore demo cycles' })).toBeNull();
    click('Restore a backup');
    expect(app.nav.settings()).toBe('restore');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('starts an empty chart', () => {
    const { app } = open();
    click('Step 3');
    expect(screen.queryByRole('button', { name: 'Explore demo cycles' })).toBeNull();
    click('Start');
    expect(app.data.observations()).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
