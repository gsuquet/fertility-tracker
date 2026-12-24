import { screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { isSealed } from '../../../domain/appLock';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { closeLockedStorage, flushStorage } from '../../../utils/storage';
import { STORAGE_LOG_DRAFT_KEY, STORAGE_SHARED_CHART_KEY } from '../../../utils/storageKeys';
import { createFakeIndexedDb } from '../../../test/fakeIndexedDb';
import { createRelayHarness } from '../../../test/relayHarness';
import { openKeyStore } from '../../../sync/keyStore';
import * as runner from '../../../sync/syncRunner';
import { Shell } from '../../app/Shell';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';

const yesterday = addDays(getTodayStr(), -1);
const stored = () => localStorage.getItem(STORAGE_LOG_DRAFT_KEY);
const code = () => screen.getByRole('textbox', { name: 'Type the code' });
const notes = () => screen.getByRole('textbox', { name: /^Notes/ });

const start = () => {
  const { relay } = createRelayHarness();
  const keyStore = openKeyStore(createFakeIndexedDb().factory);
  const result = renderWithApp(
    () => <Shell />,
    {},
    async () => ({ relay, keyStore, runner })
  );
  flush();
  return result;
};

const startLocked = async () => {
  const result = start();
  await result.app.lock.turnOn('482913740615');
  result.app.nav.openLog(yesterday);
  flush();
  return result;
};

describe('a day that is typed but not saved', () => {
  beforeEach(() => {
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload: vi.fn() });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await closeLockedStorage();
  });

  it('comes back after the lock, and is encrypted until then', async () => {
    storeObservations([{ id: 'a', date: yesterday, bleeding: 'H', notes: 'old' }]);
    const { app, unmount } = await startLocked();
    await userEvent.clear(code());
    await userEvent.type(code(), '10KLX3');
    await userEvent.clear(notes());
    await userEvent.type(notes(), 'not saved');
    await app.lock.lockNow();
    expect(window.location.reload).toHaveBeenCalledOnce();
    expect(isSealed(stored())).toBe(true);
    unmount();

    const next = start();
    expect(within(screen.getByRole('dialog')).getByRole('heading')).toHaveTextContent(/^Edit /);
    expect(code()).toHaveValue('10KLX3');
    expect(notes()).toHaveValue('not saved');
    expect(next.app.data.observations()[0]?.notes).toBe('old');
    expect(stored()).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    flush();
    expect(next.app.data.observations()[0]).toMatchObject({ id: 'a', notes: 'not saved' });
    next.app.nav.openLog(getTodayStr());
    flush();
    expect(code()).toHaveValue('');
  });

  it('keeps nothing when the form has no change, or is closed', async () => {
    const { app } = await startLocked();
    await app.lock.lockNow();
    expect(stored()).toBeNull();
    await userEvent.type(notes(), 'gone');
    app.nav.closeLog();
    flush();
    await app.lock.lockNow();
    expect(stored()).toBeNull();
  });

  it('ignores a draft that it cannot read, and one of a device that only reads', () => {
    localStorage.setItem(STORAGE_LOG_DRAFT_KEY, '[]');
    start().unmount();
    expect(screen.queryByRole('dialog')).toBeNull();
    localStorage.setItem(STORAGE_LOG_DRAFT_KEY, 'broken');
    start().unmount();
    localStorage.setItem(STORAGE_SHARED_CHART_KEY, '[]');
    localStorage.setItem(STORAGE_LOG_DRAFT_KEY, JSON.stringify([{ date: yesterday }]));
    start();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stored()).toBeNull();
  });

  it('goes away with all the data', async () => {
    const { app } = start();
    localStorage.setItem(STORAGE_LOG_DRAFT_KEY, JSON.stringify([{ date: yesterday }]));
    app.data.clearAllData();
    expect(stored()).toBeNull();
    await flushStorage();
  });

  it('stays in the open form when a sync changes nothing in the day', async () => {
    storeObservations([{ id: 'a', date: yesterday, bleeding: 'H' }]);
    const { app } = start();
    app.nav.openLog(yesterday);
    flush();
    await userEvent.type(notes(), 'typing');
    app.data.applySyncedObservations([{ date: yesterday, bleeding: 'H' }], false);
    flush();
    expect(notes()).toHaveValue('typing');
    // Another device changed the day: the form shows the new day
    app.data.applySyncedObservations([{ date: yesterday, bleeding: 'L' }], true);
    flush();
    expect(notes()).toHaveValue('');
    expect(code()).toHaveValue('L');
    app.data.applySyncedObservations([], true);
    flush();
    expect(code()).toHaveValue('');
  });
});
