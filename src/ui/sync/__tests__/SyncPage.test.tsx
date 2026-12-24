import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { serializeConflicts } from '../../../domain/sync/syncStorage';
import { createVault } from '../../../sync/deviceVault';
import type { KeyStore } from '../../../sync/keyStore';
import type { RelayClient } from '../../../sync/relayClient';
import * as runner from '../../../sync/syncRunner';
import { joinMember } from '../../../test/joinMember';
import { createMemoryKeyStore, createRelayHarness } from '../../../test/relayHarness';
import { signInAgain } from '../../../utils/signIn';
import {
  STORAGE_LAST_SYNC_AT_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_SYNC_ACTIVITY_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
} from '../../../utils/storageKeys';
import { STORAGE_BLOCKED } from '../../../utils/syncFailure';
import { Shell } from '../../app/Shell';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { lastSyncText, nameOf } from '../SyncPage';

vi.mock('../../../utils/signIn', async original => ({
  ...(await original<object>()),
  signInAgain: vi.fn(),
}));

const loadOf = (relay: RelayClient, keyStore: KeyStore) => async () => ({
  relay,
  keyStore,
  runner,
});
const owner = async () => {
  const harness = createRelayHarness();
  const keyStore = createMemoryKeyStore();
  const made = await createVault(harness.relay, keyStore, 'Phone');
  return { ...harness, keyStore, record: made.record, code: made.recoveryCode };
};
const until = (check: () => void) =>
  vi.waitFor(
    () => {
      flush();
      check();
    },
    { timeout: 3000 }
  );
const open = (page: string, relay: RelayClient, keyStore: KeyStore) => {
  const view = renderWithApp(() => <Shell />, {}, loadOf(relay, keyStore));
  view.app.nav.openSettings(page);
  flush();
  return view;
};
const click = (name: string | RegExp, where: HTMLElement = document.body) => {
  fireEvent.click(within(where).getByRole('button', { name }));
  flush();
};
const dialog = (name: string) => screen.getByRole('dialog', { name });
const type = (where: HTMLElement, label: string, text: string) => {
  const input = within(where).getByLabelText(label) as HTMLInputElement;
  input.value = text;
  fireEvent.input(input);
  flush();
};
const submit = (where: HTMLElement) => {
  fireEvent.submit(where.querySelector('form') as HTMLFormElement);
  flush();
};

describe('lastSyncText', () => {
  const s = {
    syncedJustNow: 'now',
    lastSyncToday: 'today {time}',
    lastSync: 'on {date}',
    notSynced: 'never',
  };
  it('tells when the last sync ran', () => {
    const now = new Date('2026-12-17T15:00:00').getTime();
    expect(lastSyncText(s, 'en-US', null, null, now)).toBe('never');
    expect(lastSyncText(s, 'en-US', null, '2026-12-01', now)).toBe('on Dec 1, 2026');
    expect(lastSyncText(s, 'en-US', now - 1000, null, now)).toBe('now');
    expect(lastSyncText(s, 'en-US', now - 3_600_000, null, now)).toBe('today 2:00 PM');
    expect(lastSyncText(s, 'en-US', now - 86_400_000, null, now)).toBe('on Dec 16, 2026, 3:00 PM');
  });
});

describe('nameOf', () => {
  it('names a device without a name', () => {
    const s = { deviceRecovery: 'Recovery code', deviceNoName: 'No name' };
    expect(nameOf(s, { id: 'a', kind: 'other', role: 'owner', name: null } as never)).toBe(
      'No name'
    );
  });
});

describe('DevicesPage', () => {
  it('deletes the synced chart from the server after a confirmation', async () => {
    const own = await owner();
    await joinMember(own.relay, own.keyStore, 'reader');
    open('devices', own.relay, own.keyStore);
    const button = () =>
      screen.getByRole('button', { name: 'Delete the synced chart from the server' });
    // The button waits for the list of the devices
    await until(() => expect(button()).toBeEnabled());
    click('Delete the synced chart from the server');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Every device and partner stops');
    expect(own.objects.has(`vaults/${own.record.vaultId}`)).toBe(true);
    click('Delete', screen.getByRole('alertdialog'));
    await until(() => screen.getByRole('button', { name: /^Turn on sync/ }));
    expect([...own.objects.keys()].some(key => key.startsWith('vaults/'))).toBe(false);
    expect(await own.keyStore.load()).toBeNull();
  });

  it('says when the server refuses the delete', async () => {
    const own = await owner();
    const refusing = {
      ...own.relay,
      deleteVault: async () => ({ ok: false as const, status: 503, error: 'unavailable' }),
    };
    open('devices', refusing, own.keyStore);
    await until(() =>
      expect(
        screen.getByRole('button', { name: 'Delete the synced chart from the server' })
      ).toBeEnabled()
    );
    click('Delete the synced chart from the server');
    click('Delete', screen.getByRole('alertdialog'));
    await until(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(await own.keyStore.load()).not.toBeNull();
  });

  it('shows no delete of the synced chart to a reader', async () => {
    const own = await owner();
    const reader = await joinMember(own.relay, own.keyStore, 'reader');
    open('partner', own.relay, reader.keyStore);
    await until(() => screen.getByRole('button', { name: 'Stop viewing' }));
    expect(
      screen.queryByRole('button', { name: 'Delete the synced chart from the server' })
    ).toBeNull();
  });

  it('uses a record that another tab saved, and shows the older activity', async () => {
    const own = await owner();
    const keyStore = createMemoryKeyStore();
    localStorage.setItem(
      STORAGE_SYNC_ACTIVITY_KEY,
      JSON.stringify([
        { at: Date.now() - 3 * 86_400_000, kind: 'received', n: 2 },
        { at: Date.now() - 4 * 86_400_000, kind: 'error', reason: 'relay' },
      ])
    );
    open('devices', own.relay, keyStore);
    await until(() => screen.getByRole('button', { name: /^Turn on sync/ }));
    await keyStore.save(own.record);
    click(/^Turn on sync/);
    type(dialog('Name this device'), 'Device name', 'Phone');
    submit(dialog('Name this device'));
    await until(() => screen.getByText('This device · Can change the chart'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('2 days came from other devices')).toBeInTheDocument();
    expect(screen.getByText('Sync failed')).toBeInTheDocument();
    click('Turn off sync on this device');
    click('Turn off', screen.getByRole('alertdialog'));
    await until(() => screen.getByRole('button', { name: /^Recover with a code/ }));
    await keyStore.save(own.record);
    click(/^Recover with a code/);
    type(dialog('Recover with a code'), 'Recovery code', 'X');
    type(dialog('Recover with a code'), 'Device name', 'Phone');
    submit(dialog('Recover with a code'));
    await until(() => screen.getByText('This device · Can change the chart'));
  });

  it('follows the key store after a failed action, even when it cannot read it', async () => {
    let broken = false;
    const keyStore = {
      load: async () => {
        if (broken) throw new Error('gone');
        return null;
      },
      save: async () => {
        broken = true;
        throw new Error('quota');
      },
      savePlain: async () => undefined,
      clear: async () => undefined,
    };
    open('devices', createRelayHarness().relay, keyStore);
    await until(() => screen.getByRole('button', { name: /^Turn on sync/ }));
    click(/^Turn on sync/);
    type(dialog('Name this device'), 'Device name', 'Phone');
    submit(dialog('Name this device'));
    await until(() => expect(screen.getByRole('alert')).toHaveTextContent('The sync failed'));
  });

  it('tells when the list of devices does not load', async () => {
    const own = await owner();
    own.failWhen(() => true);
    open('devices', own.relay, own.keyStore);
    await until(() => expect(screen.getByRole('alert')).toHaveTextContent('No connection'));
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('turns on sync, shows the recovery code, then the devices and the activity', async () => {
    const harness = createRelayHarness();
    const keyStore = createMemoryKeyStore();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { app } = open('devices', harness.relay, keyStore);
    await until(() => screen.getByRole('button', { name: /^Turn on sync/ }));
    expect(screen.getByText(/Your days stay on this device/)).toBeInTheDocument();
    click(/^Turn on sync/);
    const naming = dialog('Name this device');
    submit(naming);
    expect(within(naming).getByRole('alert')).toHaveTextContent('Type a name');
    fireEvent(naming, new Event('cancel'));
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    click(/^Turn on sync/);
    type(dialog('Name this device'), 'Device name', 'Phone');
    submit(dialog('Name this device'));
    await until(() => dialog('Your recovery code'));
    const code = dialog('Your recovery code');
    fireEvent(code, new Event('cancel'));
    click('Copy', code);
    await until(() => within(code).getByRole('button', { name: 'Copied' }));
    click('I wrote it down', code);
    expect(await keyStore.load()).not.toBeNull();
    await until(() => screen.getByText('This device · Can change the chart'));
    expect(screen.getByText('Recovery code')).toBeInTheDocument();
    await until(() => expect(app.sync.activity()[0]?.kind).toBe('synced'));
    expect(screen.getByText('Synced, nothing new')).toBeInTheDocument();
    await until(() => screen.getByText('Synced just now'));
    click('Sync now');
    expect(screen.getByText('Syncing…')).toBeInTheDocument();
    await until(() => expect(screen.getByRole('button', { name: 'Sync now' })).toBeEnabled());
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('makes a new recovery code, and turns off sync', async () => {
    const own = await owner();
    const { app } = open('devices', own.relay, own.keyStore);
    await until(() => screen.getByRole('button', { name: /^New recovery code/ }));
    click(/^New recovery code/);
    await until(() => dialog('Your recovery code'));
    click('I wrote it down');
    click('Turn off sync on this device');
    click('Cancel', screen.getByRole('alertdialog'));
    click('Turn off sync on this device');
    click('Turn off', screen.getByRole('alertdialog'));
    await until(() => screen.getByRole('button', { name: /^Turn on sync/ }));
    expect(await own.keyStore.load()).toBeNull();
    expect(app.sync.activity()[0]?.kind).toBe('left');
  });

  it('recovers with a code, but not while an undo copy exists', async () => {
    const own = await owner();
    const keyStore = createMemoryKeyStore();
    const { app } = open('devices', own.relay, keyStore);
    await until(() => screen.getByRole('button', { name: /^Recover with a code/ }));
    storeObservations([]);
    app.data.saveObservation({ date: '2026-10-01', bleeding: 'H' });
    app.data.importDataJson('[]');
    flush();
    click(/^Recover with a code/);
    const recover = dialog('Recover with a code');
    type(recover, 'Recovery code', 'WRONG');
    type(recover, 'Device name', 'Tablet');
    submit(recover);
    expect(within(recover).getByRole('alert')).toHaveTextContent(
      'Click Undo or Delete the copy first.'
    );
    app.data.dismissUndo();
    flush();
    submit(recover);
    await until(() => expect(within(recover).getByRole('alert')).toHaveTextContent('not valid'));
    expect(screen.queryByText(/This code is not valid/, { selector: '.card p' })).toBeNull();
    type(recover, 'Recovery code', own.code);
    submit(recover);
    expect(within(recover).getByRole('button', { name: 'Working…' })).toBeDisabled();
    submit(recover);
    fireEvent(recover, new Event('cancel'));
    await until(() => dialog('Your recovery code'));
    expect(await keyStore.load()).toMatchObject({ vaultId: own.record.vaultId });
    click('I wrote it down');
  });

  it('opens an invitation link, and reads the record again after the join', async () => {
    const own = await owner();
    const keyStore = createMemoryKeyStore();
    open('devices', own.relay, keyStore);
    await until(() => screen.getByRole('button', { name: /^Join with a link/ }));
    click(/^Join with a link/);
    click('Cancel', dialog('Join with a link'));
    click(/^Join with a link/);
    type(dialog('Join with a link'), 'Invitation link', 'no fragment');
    submit(dialog('Join with a link'));
    await until(() =>
      expect(within(dialog('Join a synced chart')).getByRole('alert')).toHaveTextContent(
        'not valid'
      )
    );
    click('Close', dialog('Join a synced chart'));
    click(/^Join with a link/);
    type(dialog('Join with a link'), 'Invitation link', 'https://x/#invite=bad');
    submit(dialog('Join with a link'));
    await until(() => within(dialog('Join a synced chart')).getByRole('button', { name: 'Close' }));
    // The join saved a record: the page shows the devices
    await keyStore.save(own.record);
    click('Close', dialog('Join a synced chart'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await until(() => screen.getByText('This device · Can change the chart'));
  });

  it('lists the devices, adds one, removes them, and gets a new code after an owner goes', async () => {
    const own = await owner();
    await joinMember(own.relay, own.keyStore, 'reader', 'Sam');
    await joinMember(own.relay, own.keyStore, 'owner', 'Laptop');
    const { app } = open('devices', own.relay, own.keyStore);
    await until(() => screen.getByText('Sam'));
    click(/^Invite a device/);
    await until(() => screen.getByRole('textbox', { name: 'Invitation link' }));
    click('Cancel', dialog('Invite a device'));
    await until(() => expect(screen.getByRole('button', { name: 'Remove Sam' })).toBeEnabled());
    click('Remove Sam');
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'This device stops syncing at once. It keeps'
    );
    click('Cancel', screen.getByRole('alertdialog'));
    click('Remove Sam');
    click('Remove', screen.getByRole('alertdialog'));
    await until(() => expect(screen.queryByText('Sam')).toBeNull());
    expect(app.sync.activity()[0]).toMatchObject({ kind: 'removed', reason: 'Sam' });
    click('Remove Laptop');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('new recovery code');
    click('Remove', screen.getByRole('alertdialog'));
    await until(() => dialog('Your recovery code'));
    click('I wrote it down');
    await until(() => expect(screen.queryByText('Laptop')).toBeNull());
  });

  it('shows the days to check', async () => {
    const own = await owner();
    const clock = { time: 5, counter: 0, member: 'm' };
    localStorage.setItem(
      STORAGE_SYNC_CONFLICTS_KEY,
      serializeConflicts([{ date: '2026-10-02', day: null, clock }])
    );
    open('devices', own.relay, own.keyStore);
    await until(() => screen.getByRole('button', { name: /^1 day changed on two devices/ }));
    click(/^1 day changed on two devices/);
    click('Dismiss', dialog('Days to check'));
    await until(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('tells why a sync did nothing, until a sync finishes', async () => {
    const own = await owner();
    const { app } = open('devices', own.relay, own.keyStore);
    await until(() => expect(screen.getByRole('button', { name: 'Sync now' })).toBeEnabled());
    await until(() => expect(app.sync.lastSyncedAt()).not.toBeNull());
    const stored = '[{"date":"2026-10-09","bleeding":"H"}]';
    localStorage.setItem(STORAGE_OBSERVATIONS_KEY, stored);
    click('Sync now');
    await until(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Another tab has different days')
    );
    localStorage.setItem(STORAGE_OBSERVATIONS_KEY, '[]');
    await until(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
    click('Try again');
    await until(() => expect(screen.queryByRole('alert')).toBeNull());
    // The reason of the last sync, not the error of an earlier one
    const load = own.keyStore.load;
    own.keyStore.load = async () => {
      throw new Error('blocked');
    };
    await app.sync.syncNow();
    flush();
    expect(screen.getByRole('alert')).toHaveTextContent('The sync could not start');
    own.keyStore.load = load;
  });

  it('tells about a failed sync, and tries again', async () => {
    const own = await owner();
    const reader = await joinMember(own.relay, own.keyStore, 'reader', 'Sam');
    own.failWhen(() => true);
    open('devices', own.relay, reader.keyStore);
    await until(() => expect(screen.getByRole('alert')).toHaveTextContent('No connection'));
    own.failWhen(null);
    click('Try again');
    await until(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('gives the error code of a failure, and a reload for an expired sign-in', async () => {
    const own = await owner();
    const reader = await joinMember(own.relay, own.keyStore, 'reader', 'Sam');
    let answer = { ok: false as const, status: 500, error: 'boom' };
    const relay: RelayClient = { ...own.relay, getVault: async () => answer };
    open('devices', relay, reader.keyStore);
    await until(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The sync failed. Try again later. Error code: 500 boom'
      )
    );
    answer = { ok: false as const, status: 302, error: 'signIn' };
    click('Try again');
    await until(() => expect(screen.getByRole('alert')).toHaveTextContent('Your sign-in'));
    expect(screen.getByRole('button', { name: 'Settings, needs attention' })).toBeInTheDocument();
    click('Reload');
    expect(signInAgain).toHaveBeenCalled();
  });

  it('tells when the last sync is old, and when an action failed', async () => {
    const own = await owner();
    const fail = false;
    const relay: RelayClient = {
      ...own.relay,
      putVault: async (...args) =>
        fail ? { ok: false, status: 0, error: 'network' } : own.relay.putVault(...args),
    };
    const blocked: RelayClient = { ...relay, getVault: async () => new Promise(() => undefined) };
    localStorage.setItem(STORAGE_LAST_SYNC_AT_KEY, String(Date.now() - 3 * 86_400_000));
    open('devices', blocked, own.keyStore);
    await until(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('did not sync for more than one day')
    );
  });

  it('shows the failure of an action without Try again', async () => {
    const own = await owner();
    let fail = false;
    const relay: RelayClient = {
      ...own.relay,
      putVault: async (...args) =>
        fail ? { ok: false, status: 0, error: 'network' } : own.relay.putVault(...args),
    };
    open('devices', relay, own.keyStore);
    await until(() => screen.getByRole('button', { name: /^New recovery code/ }));
    fail = true;
    click(/^New recovery code/);
    await until(() => expect(screen.getByRole('alert')).toHaveTextContent('No connection'));
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says when the browser blocks the storage of the record, or fails to read it', async () => {
    const error = Object.assign(new Error('blocked'), { name: STORAGE_BLOCKED });
    const keyStore = { ...createMemoryKeyStore(), load: async () => Promise.reject(error) };
    const first = open('devices', createRelayHarness().relay, keyStore);
    await until(() => screen.getByText(/this browser blocks it/));
    expect(screen.queryByRole('button', { name: /^Turn on sync/ })).toBeNull();
    first.unmount();
    const broken = { ...createMemoryKeyStore(), load: async () => Promise.reject(new Error('x')) };
    open('devices', createRelayHarness().relay, broken);
    await until(() => expect(screen.getByRole('alert')).toHaveTextContent('The sync failed'));
  });

  it('stops viewing the chart of a partner', async () => {
    const own = await owner();
    const reader = await joinMember(own.relay, own.keyStore, 'reader', 'Sam');
    localStorage.setItem(STORAGE_SHARED_READ_KEY, '2026-12-01');
    const { app } = open('devices', own.relay, reader.keyStore);
    await until(() => screen.getByRole('button', { name: 'Stop viewing' }));
    expect(screen.queryByRole('button', { name: /^Invite a device/ })).toBeNull();
    click('Stop viewing');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Stop viewing the shared chart?');
    click('Stop viewing', screen.getByRole('alertdialog'));
    await until(() => expect(app.sync.activity()[0]?.kind).toBe('left'));
  });
});

describe('PartnerPage', () => {
  it('asks to turn on sync first', async () => {
    const { app } = open('partner', createRelayHarness().relay, createMemoryKeyStore());
    await until(() => screen.getByText(/Turn on sync first/));
    click('Turn on sync');
    expect(app.nav.settings()).toBe('devices');
  });

  it('lists the partners and invites one', async () => {
    const own = await owner();
    await joinMember(own.relay, own.keyStore, 'reader', 'Sam');
    await joinMember(own.relay, own.keyStore, 'owner', 'Laptop');
    open('partner', own.relay, own.keyStore);
    await until(() => screen.getByText('Sam'));
    expect(screen.queryByText('Laptop')).toBeNull();
    click('Invite a partner');
    await until(() => screen.getByRole('textbox', { name: 'Invitation link' }));
    click('Cancel', dialog('Invite a partner'));
    await until(() =>
      expect(screen.getByRole('button', { name: 'Invite a partner' })).toBeEnabled()
    );
  });

  it('tells a partner that the chart is shared, and stops viewing it', async () => {
    const own = await owner();
    const reader = await joinMember(own.relay, own.keyStore, 'reader', 'Sam');
    open('partner', own.relay, reader.keyStore);
    await until(() => screen.getByText(/You are viewing a shared chart/));
    click('Stop viewing');
    click('Stop viewing', screen.getByRole('alertdialog'));
    await until(() => screen.getByText(/Turn on sync first/));
  });
});
