import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { takeSnapshot } from '../../../domain/autoBackup';
import { serializeObservations } from '../../../domain/storageFormat';
import { writeObservations } from '../../../domain/storedObservations';
import { createVault, vaultStoreOf } from '../../../sync/deviceVault';
import type { DeviceRecord, KeyStore } from '../../../sync/keyStore';
import type { RelayClient } from '../../../sync/relayClient';
import * as runner from '../../../sync/syncRunner';
import { joinMember } from '../../../test/joinMember';
import { createMemoryKeyStore, createRelayHarness } from '../../../test/relayHarness';
import type { Observation } from '../../../types/crms';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { signInAgain } from '../../../utils/signIn';
import {
  STORAGE_LAST_SYNC_AT_KEY,
  STORAGE_LAST_SYNC_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SNAPSHOTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../../utils/storageKeys';
import { Shell } from '../../app/Shell';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';

vi.mock('../../../utils/signIn', async original => ({
  ...(await original<object>()),
  signInAgain: vi.fn(),
}));

const today = getTodayStr();
const days = [
  { id: 'a', date: addDays(today, -2), bleeding: 'H' as const },
  { id: 'b', date: addDays(today, -1), stretch: '0' as const },
];

const until = (check: () => void) =>
  vi.waitFor(
    () => {
      flush();
      check();
    },
    { timeout: 3000 }
  );
const click = (name: string, where: HTMLElement = document.body) => {
  fireEvent.click(within(where).getByRole('button', { name }));
  flush();
};
const question = () => screen.getByRole('alertdialog');
const ask = async () => {
  click('Delete all data');
  await until(() => expect(question()).toBeInTheDocument());
};
const refusal = (text: string) =>
  until(() => expect(within(question()).getByRole('alert')).toHaveTextContent(text));

const owner = async () => {
  const harness = createRelayHarness();
  const keyStore = createMemoryKeyStore();
  await createVault(harness.relay, keyStore, 'Phone');
  const other = await joinMember(harness.relay, keyStore, 'owner');
  /** The days that the vault still has, read by another device. */
  const shared = async () => {
    const read = await vaultStoreOf(harness.relay, other.keyStore, other.record).read();
    return read?.days.filter(entry => entry.day !== null).length ?? 0;
  };
  return { ...harness, keyStore, shared };
};
const open = (relay: RelayClient, keyStore: KeyStore) => {
  const view = renderWithApp(
    () => <Shell />,
    {},
    async () => ({ relay, keyStore, runner })
  );
  view.app.nav.openSettings();
  flush();
  return view.app;
};
const openSynced = async (relay: RelayClient, keyStore: KeyStore) => {
  // With its mark, as this version writes it: the sync keeps its state from the start
  writeObservations(serializeObservations(days as unknown as Observation[]));
  const app = open(relay, keyStore);
  await until(() => expect(app.sync.lastSyncedAt()).not.toBeNull());
  await ask();
  return app;
};

describe('Delete all data on a synced device', () => {
  it('deletes on this device only: the device leaves the sync, and the vault keeps the days', async () => {
    const { relay, keyStore, shared } = await owner();
    const app = await openSynced(relay, keyStore);
    expect(question()).toHaveTextContent('this device also stops syncing');
    click('Delete on this device only');
    // The dialog stays while the device leaves
    expect(screen.getByRole('button', { name: 'Working…' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    click('Delete on all devices');
    expect(app.data.observations()).toHaveLength(2);
    fireEvent(question(), new Event('cancel', { cancelable: true }));
    flush();
    expect(question()).toBeInTheDocument();
    await until(() => expect(app.data.observations()).toHaveLength(0));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await keyStore.load()).toBeNull();
    expect(localStorage.getItem(STORAGE_SYNC_STATE_KEY)).toBeNull();
    expect(localStorage.getItem(STORAGE_LAST_SYNC_AT_KEY)).toBeNull();
    await expect(app.sync.syncNow()).resolves.toEqual({ status: 'off' });
    expect(await shared()).toBe(2);
    click('Undo');
    expect(app.data.observations()).toHaveLength(2);
    // Now without a vault, the question has one action
    await ask();
    expect(within(question()).getByRole('button', { name: 'Delete all' })).toBeInTheDocument();
  });

  it('deletes on all devices: the next sync deletes the days in the vault', async () => {
    const { relay, keyStore, shared } = await owner();
    const app = await openSynced(relay, keyStore);
    expect(await shared()).toBe(2);
    click('Cancel');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(app.data.observations()).toHaveLength(2);
    await ask();
    click('Delete on all devices');
    await until(() => expect(app.data.observations()).toHaveLength(0));
    await expect(app.sync.syncNow()).resolves.toMatchObject({ status: 'synced' });
    expect(await shared()).toBe(0);
    expect(await keyStore.load()).not.toBeNull();
  });

  it('deletes nothing without a connection, and tells why', async () => {
    const { relay, keyStore, failWhen } = await owner();
    const app = await openSynced(relay, keyStore);
    failWhen(() => true);
    click('Delete on this device only');
    await refusal('No day was deleted or replaced. No connection.');
    expect(app.data.observations()).toHaveLength(2);
    expect(await keyStore.load()).not.toBeNull();
    failWhen(null);
    click('Delete on this device only');
    await until(() => expect(app.data.observations()).toHaveLength(0));
  });

  it('deletes nothing when the device cannot leave after its sync', async () => {
    const { relay, keyStore, failWhen } = await owner();
    const app = await openSynced(relay, keyStore);
    failWhen(request => request.method === 'PUT');
    click('Delete on this device only');
    await until(() => expect(within(question()).getByRole('alert')).toBeInTheDocument());
    expect(app.data.observations()).toHaveLength(2);
    expect(await keyStore.load()).not.toBeNull();
  });

  it('deletes nothing when another tab has other days', async () => {
    const { relay, keyStore } = await owner();
    const app = await openSynced(relay, keyStore);
    storeObservations(days.slice(0, 1));
    click('Delete on this device only');
    await refusal('Another tab has different');
    expect(app.data.observations()).toHaveLength(2);
  });

  it('goes on for a device that another device removed', async () => {
    const { relay, keyStore, objects } = await owner();
    const app = await openSynced(relay, keyStore);
    const record = (await keyStore.load()) as DeviceRecord;
    objects.delete(`vaults/${record.vaultId}`);
    click('Delete on this device only');
    await until(() => expect(app.data.observations()).toHaveLength(0));
    expect(await keyStore.load()).toBeNull();
  });

  it('goes on when another tab already turned off the sync', async () => {
    const { relay, keyStore, shared } = await owner();
    const app = await openSynced(relay, keyStore);
    await keyStore.clear();
    click('Delete on this device only');
    await until(() => expect(app.data.observations()).toHaveLength(0));
    expect(await shared()).toBe(2);
  });

  it('deletes nothing when the browser refused the last save', async () => {
    const { relay, keyStore } = await owner();
    const app = await openSynced(relay, keyStore);
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(key => {
      if (key === STORAGE_OBSERVATIONS_KEY) throw new Error('full');
    });
    app.data.saveObservation({ date: today, bleeding: 'L' });
    flush();
    setItem.mockRestore();
    click('Delete on this device only');
    await refusal('could not save your last change');
    expect(app.data.observations()).toHaveLength(3);
    expect(await keyStore.load()).not.toBeNull();
  });

  /** Saves a day at the write of the vault with this number, as another tab does. */
  const saveDayAtWrite = (
    harness: Awaited<ReturnType<typeof owner>>,
    app: ReturnType<typeof open>,
    number: number
  ) => {
    let writes = 0;
    harness.failWhen(request => {
      if (request.method === 'PUT') writes += 1;
      if (request.method === 'PUT' && writes === number)
        app.data.saveObservation({ date: today, bleeding: 'L' });
      return false;
    });
  };

  it('keeps a day that another tab saved during the last sync', async () => {
    const own = await owner();
    const app = await openSynced(own.relay, own.keyStore);
    app.data.saveObservation({ date: addDays(today, -3), bleeding: 'L' });
    flush();
    saveDayAtWrite(own, app, 1);
    click('Delete on this device only');
    await refusal('Another tab has different');
    expect(app.data.observations()).toHaveLength(4);
    expect(await own.keyStore.load()).not.toBeNull();
  });

  it('keeps a day that another tab saved while the device leaves, then deletes it when asked again', async () => {
    const own = await owner();
    const app = await openSynced(own.relay, own.keyStore);
    saveDayAtWrite(own, app, 1);
    click('Delete on this device only');
    await refusal('some of its days are only here');
    expect(app.data.observations()).toHaveLength(3);
    expect(await own.keyStore.load()).toBeNull();
    click('Delete on this device only');
    await until(() => expect(app.data.observations()).toHaveLength(0));
    expect(await own.shared()).toBe(2);
  });

  it('syncs first when the next sync would bring the days back', async () => {
    const { relay, keyStore, shared, failWhen } = await owner();
    const app = await openSynced(relay, keyStore);
    localStorage.removeItem(STORAGE_SYNC_STATE_KEY);
    failWhen(() => true);
    click('Delete on all devices');
    await refusal('No connection');
    expect(app.data.observations()).toHaveLength(2);
    failWhen(null);
    localStorage.removeItem(STORAGE_SYNC_STATE_KEY);
    click('Delete on all devices');
    await until(() => expect(app.data.observations()).toHaveLength(0));
    await expect(app.sync.syncNow()).resolves.toMatchObject({ status: 'synced' });
    expect(app.data.observations()).toHaveLength(0);
    expect(await shared()).toBe(0);
  });

  it('asks where to delete when another tab turns on the sync during the question', async () => {
    const harness = createRelayHarness();
    const keyStore = createMemoryKeyStore();
    storeObservations(days);
    const app = open(harness.relay, keyStore);
    await until(() => expect(app.sync.hasRecord()).toBe(false));
    await ask();
    await createVault(harness.relay, keyStore, 'Phone');
    click('Delete all');
    await until(() => screen.getByRole('button', { name: 'Delete on all devices' }));
    expect(app.data.observations()).toHaveLength(2);
  });

  it('deletes one time at a double tap, so that Undo brings the days back', async () => {
    const keyStore = createMemoryKeyStore();
    storeObservations(days);
    const app = open(createRelayHarness().relay, {
      ...keyStore,
      load: () => new Promise(resolve => setTimeout(() => resolve(null), 30)),
    });
    await ask();
    click('Delete all');
    click('Delete all');
    await until(() => expect(app.data.observations()).toHaveLength(0));
    await new Promise(resolve => setTimeout(resolve, 60));
    click('Undo');
    expect(app.data.observations()).toHaveLength(2);
  });

  it('syncs first when the first sync did not finish', async () => {
    const { relay, keyStore, shared, failWhen } = await owner();
    const app = await openSynced(relay, keyStore);
    // A first sync that fails keeps the local clocks, without the content of the vault
    localStorage.removeItem(STORAGE_SYNC_STATE_KEY);
    failWhen(() => true);
    await app.sync.syncNow();
    expect(localStorage.getItem(STORAGE_SYNC_STATE_KEY)).not.toBeNull();
    failWhen(null);
    click('Delete on all devices');
    await until(() => expect(app.data.observations()).toHaveLength(0));
    await app.sync.syncNow();
    expect(app.data.observations()).toHaveLength(0);
    expect(await shared()).toBe(0);
  });

  it('gives a way to sign in again', async () => {
    const { relay, keyStore } = await owner();
    const signedOut = { on: false };
    const app = await openSynced(
      {
        ...relay,
        getVault: async (...args) =>
          signedOut.on ? { ok: false, status: 302, error: 'signIn' } : relay.getVault(...args),
      },
      keyStore
    );
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
    signedOut.on = true;
    click('Delete on this device only');
    await refusal('Your sign-in to this site expired');
    click('Reload');
    expect(signInAgain).toHaveBeenCalledOnce();
    expect(app.data.observations()).toHaveLength(2);
  });

  it('asks where to delete when the sync code does not load, after an earlier sync', async () => {
    localStorage.setItem(STORAGE_LAST_SYNC_KEY, today);
    storeObservations(days);
    const view = renderWithApp(
      () => <Shell />,
      {},
      () => Promise.reject(new Error('offline'))
    );
    view.app.nav.openSettings();
    flush();
    await ask();
    expect(screen.getByRole('button', { name: 'Delete on all devices' })).toBeInTheDocument();
  });

  it('gives a reader one action, because its days do not go to the vault', async () => {
    const { relay, keyStore } = await owner();
    const reader = await joinMember(relay, keyStore, 'reader');
    await openSynced(relay, reader.keyStore);
    expect(within(question()).getByRole('button', { name: 'Delete all' })).toBeInTheDocument();
  });
});

describe('Replace on a synced device', () => {
  const other = { id: 'c', date: addDays(today, -5), bleeding: 'M' as const };
  const file = serializeObservations([other] as unknown as Observation[]);

  /** Opens the backup file on the restore page, and chooses Replace. */
  const replaceWithFile = async (app: ReturnType<typeof open>) => {
    click('Cancel');
    app.nav.openSettings('restore');
    flush();
    fireEvent.change(screen.getByLabelText('Choose a file'), {
      target: { files: [new File([file], 'b.ftbackup')] },
    });
    await until(() => screen.getByRole('radio', { name: /Replace my chart/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Replace my chart/ }));
    flush();
    click('Restore');
    await until(() => expect(question()).toHaveTextContent('Your chart (2 observations)'));
  };
  it('replaces on all devices with a backup file', async () => {
    const { relay, keyStore, shared } = await owner();
    const app = await openSynced(relay, keyStore);
    await replaceWithFile(app);
    click('Cancel');
    expect(app.data.observations()).toHaveLength(2);
    click('Restore');
    await until(() => expect(question()).toBeInTheDocument());
    click('Replace on all devices');
    await until(() => expect(app.data.observations().map(o => o.date)).toEqual([other.date]));
    await app.sync.syncNow();
    expect(await shared()).toBe(1);
    expect(await keyStore.load()).not.toBeNull();
  });

  it('replaces on this device only: the vault keeps its days', async () => {
    const { relay, keyStore, shared } = await owner();
    const app = await openSynced(relay, keyStore);
    await replaceWithFile(app);
    click('Replace on this device only');
    await until(() => expect(app.data.observations().map(o => o.date)).toEqual([other.date]));
    expect(await keyStore.load()).toBeNull();
    expect(await shared()).toBe(2);
  });

  it('asks nothing to add the days of a file', async () => {
    const { relay, keyStore } = await owner();
    const app = await openSynced(relay, keyStore);
    click('Cancel');
    app.nav.openSettings('restore');
    flush();
    fireEvent.change(screen.getByLabelText('Choose a file'), {
      target: { files: [new File([file], 'b.ftbackup')] },
    });
    await until(() => screen.getByRole('radio', { name: /Add to my chart/ }));
    click('Restore');
    await until(() => expect(app.data.observations()).toHaveLength(3));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  const storeCopy = () =>
    localStorage.setItem(
      STORAGE_SNAPSHOTS_KEY,
      JSON.stringify([takeSnapshot([other] as unknown as Observation[], addDays(today, -1))])
    );
  const askCopy = async (app: ReturnType<typeof open>) => {
    app.nav.openSettings('backup');
    flush();
    fireEvent.click(
      screen.getAllByRole('button', { name: /Restore the copy from/ }).at(-1) as Element
    );
    await until(() => expect(question()).toHaveTextContent('replaced by this copy'));
  };

  it('asks where to restore an automatic copy', async () => {
    storeCopy();
    const { relay, keyStore, shared } = await owner();
    const app = await openSynced(relay, keyStore);
    click('Cancel');
    await askCopy(app);
    click('Cancel');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await askCopy(app);
    click('Replace on this device only');
    await until(() => expect(app.data.observations().map(o => o.date)).toEqual([other.date]));
    expect(await shared()).toBe(2);
  });

  it('asks where to restore a copy when another tab turns on the sync during the question', async () => {
    storeCopy();
    const harness = createRelayHarness();
    const keyStore = createMemoryKeyStore();
    storeObservations(days);
    const app = open(harness.relay, keyStore);
    await until(() => expect(app.sync.hasRecord()).toBe(false));
    await askCopy(app);
    await createVault(harness.relay, keyStore, 'Phone');
    click('Restore', question());
    await until(() => screen.getByRole('button', { name: 'Replace on all devices' }));
    expect(app.data.observations()).toHaveLength(2);
  });

  it('restores a copy one time at a double tap, so that Undo brings the days back', async () => {
    storeCopy();
    storeObservations(days);
    const app = open(createRelayHarness().relay, {
      ...createMemoryKeyStore(),
      load: () => new Promise(resolve => setTimeout(() => resolve(null), 30)),
    });
    await askCopy(app);
    click('Restore', question());
    click('Restore', question());
    await until(() => expect(app.data.observations()).toHaveLength(1));
    await new Promise(resolve => setTimeout(resolve, 60));
    click('Undo');
    expect(app.data.observations()).toHaveLength(2);
  });

  it('drops the question, also while it works, when another backup file opens', async () => {
    const { relay, keyStore } = await owner();
    const app = await openSynced(relay, keyStore);
    await replaceWithFile(app);
    localStorage.removeItem(STORAGE_SYNC_STATE_KEY);
    click('Replace on all devices');
    fireEvent.change(screen.getByLabelText('Choose another file'), {
      target: { files: [new File(['[]'], 'c.ftbackup')] },
    });
    await until(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await app.sync.syncNow();
    flush();
    expect(app.data.observations()).toHaveLength(2);
  });
});
