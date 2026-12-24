import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { buildDemoObservations } from '../../../domain/demoData';
import { randomBytes, toBase64Url } from '../../../domain/vault/bytes';
import { makeJoinRequest, newInvitation } from '../../../domain/vault/invitation';
import { createVault } from '../../../sync/deviceVault';
import { invitePoll } from '../../../sync/invitationRun';
import type { KeyStore } from '../../../sync/keyStore';
import type { RelayClient } from '../../../sync/relayClient';
import * as runner from '../../../sync/syncRunner';
import { createMemoryKeyStore, createRelayHarness } from '../../../test/relayHarness';
import { signInAgain } from '../../../utils/signIn';
import { qrMatrix } from '../../../utils/qrMatrix';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { serializeConflicts } from '../../../domain/sync/syncStorage';
import { STORAGE_SYNC_CONFLICTS_KEY } from '../../../utils/storageKeys';
import { ConflictsDialog, InviteDialog, JoinDialog, removeDemoDays } from '../flows';

vi.mock('../../../utils/signIn', async original => ({
  ...(await original<object>()),
  signInAgain: vi.fn(),
}));

invitePoll.ms = 10;

const POLL = 10;

const owner = async () => {
  const harness = createRelayHarness();
  const keyStore = createMemoryKeyStore();
  const made = await createVault(harness.relay, keyStore, 'Phone');
  return { ...harness, keyStore, record: made.record };
};
const loadOf = (relay: RelayClient, keyStore: KeyStore) => async () => ({
  relay,
  keyStore,
  runner,
});
const inviteKeys = (objects: Map<string, unknown>) =>
  [...objects.keys()].filter(key => key.startsWith('invites/'));

const until = (check: () => void) =>
  vi.waitFor(
    () => {
      flush();
      check();
    },
    { timeout: 3000 }
  );

const renderInvite = (
  relay: RelayClient,
  keyStore: KeyStore,
  role: 'owner' | 'reader' = 'owner'
) => {
  const onClose = vi.fn();
  const view = renderWithApp(
    () => <InviteDialog invited={role} onClose={onClose} />,
    {},
    loadOf(relay, keyStore)
  );
  return { onClose, ...view };
};
const renderJoin = (relay: RelayClient, keyStore: KeyStore, link: string) => {
  const onClose = vi.fn();
  const view = renderWithApp(
    () => <JoinDialog fragment={link.slice(link.indexOf('#'))} onClose={onClose} />,
    {},
    loadOf(relay, keyStore)
  );
  return { onClose, ...view };
};

const dialog = (name: string) => screen.getByRole('dialog', { name });
const inviteDialog = () => dialog('Invite a device');
const joinDialog = () => dialog('Join a synced chart');
const linkOf = async () => {
  let link = '';
  await until(() => {
    link = (screen.getByRole('textbox', { name: 'Invitation link' }) as HTMLInputElement).value;
    expect(link).toContain('#invite=');
  });
  return link;
};
const click = (where: HTMLElement, name: string) => {
  fireEvent.click(within(where).getByRole('button', { name }));
  flush();
};
const typeName = async (name = 'Tablet') => {
  await until(() => expect(within(joinDialog()).getByLabelText('Device name')).toBeInTheDocument());
  const input = within(joinDialog()).getByLabelText('Device name') as HTMLInputElement;
  input.value = name;
  fireEvent.input(input);
  click(joinDialog(), 'Continue');
};
const codeIn = (where: HTMLElement) => within(where).getByText(/^\d{3} \d{3}$/).textContent;

describe('InviteDialog and JoinDialog', () => {
  afterEach(() => Reflect.deleteProperty(navigator, 'clipboard'));

  it('add a device when both confirm the same code, the new device first', async () => {
    const own = await owner();
    const newStore = createMemoryKeyStore();
    const invite = renderInvite(own.relay, own.keyStore);
    const link = await linkOf();
    expect(link).toMatch(/^http:\/\/localhost:\d+\/#invite=[\w-]+\.[\w-]+$/);
    const qr = within(inviteDialog()).getByRole('img', { name: 'QR code of the invitation link' });
    const size = (qrMatrix(link) as boolean[][]).length + 8;
    expect(qr.getAttribute('viewBox')).toBe(`0 0 ${size} ${size}`);

    storeObservations([
      ...buildDemoObservations('2026-10-20'),
      { id: 'mine', date: '2026-10-01', bleeding: 'H' },
    ]);
    const join = renderJoin(own.relay, newStore, link);
    await typeName('');
    expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('Type a name');
    const input = within(joinDialog()).getByLabelText('Device name') as HTMLInputElement;
    fireEvent.input(input);
    flush();
    expect(within(joinDialog()).queryByRole('alert')).toBeNull();
    await typeName();
    expect(within(joinDialog()).getByRole('status')).toHaveTextContent('Waiting');

    await until(() => expect(inviteDialog()).toHaveTextContent('New device: Tablet'));
    await until(() => expect(joinDialog()).toHaveTextContent('Does the other device show'));
    expect(codeIn(inviteDialog())).toBe(codeIn(joinDialog()));

    click(joinDialog(), 'The codes match');
    expect(within(joinDialog()).getByRole('status')).toHaveTextContent('Working');
    expect(await newStore.load()).toBeNull();

    click(inviteDialog(), 'The codes match');
    await until(() => expect(inviteDialog()).toHaveTextContent('The device is added.'));
    expect(invite.app.sync.activity()[0]?.kind).toBe('invited');
    await until(() => expect(joinDialog()).toHaveTextContent('This device now syncs.'));
    expect(join.app.sync.activity().map(e => e.kind)).toContain('joined');
    expect(await newStore.load()).toMatchObject({ vaultId: own.record.vaultId, role: 'owner' });
    expect(inviteKeys(own.objects)).toEqual([]);
    // The demo days go before the join
    expect(join.app.data.observations().map(o => o.date)).toEqual(['2026-10-01']);
    click(inviteDialog(), 'Close');
    expect(invite.onClose).toHaveBeenCalled();
    click(joinDialog(), 'Close');
    expect(join.onClose).toHaveBeenCalled();
  });

  it('adds a partner when the owner confirms first', async () => {
    const own = await owner();
    const newStore = createMemoryKeyStore();
    renderInvite(own.relay, own.keyStore, 'reader');
    const link = await linkOf();
    let release: () => void = () => undefined;
    let hold = false;
    const slow: RelayClient = {
      ...own.relay,
      getVault: async (...args) => {
        if (hold) await new Promise<void>(resolve => (release = resolve));
        return own.relay.getVault(...args);
      },
    };
    const join = renderJoin(slow, newStore, link);
    await typeName('Sam');
    const invite = dialog('Invite a partner');
    await until(() => expect(invite).toHaveTextContent('New device: Sam'));
    click(invite, 'The codes match');
    await until(() => expect(invite).toHaveTextContent('The partner is added.'));
    await new Promise(resolve => setTimeout(resolve, POLL * 5));
    expect(await newStore.load()).toBeNull();
    await until(() => expect(joinDialog()).toHaveTextContent('Does the other device show'));
    hold = true;
    click(joinDialog(), 'The codes match');
    // The keys save: the dialog does not close
    fireEvent(joinDialog(), new Event('cancel'));
    expect(join.onClose).not.toHaveBeenCalled();
    await until(() => expect(release).not.toBe(undefined));
    hold = false;
    await new Promise(resolve => setTimeout(resolve, POLL));
    release();
    await until(() => expect(joinDialog()).toHaveTextContent('This device now syncs.'));
    expect(await newStore.load()).toMatchObject({ role: 'reader' });
  });

  it('copies the link, and keeps Copy when the clipboard refuses', async () => {
    const own = await owner();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { onClose } = renderInvite(own.relay, own.keyStore);
    const link = await linkOf();
    const input = screen.getByRole('textbox', { name: 'Invitation link' }) as HTMLInputElement;
    fireEvent.focus(input);
    click(inviteDialog(), 'Copy');
    await until(() => within(inviteDialog()).getByRole('button', { name: 'Copied' }));
    expect(writeText).toHaveBeenCalledWith(link);
    writeText.mockRejectedValueOnce(new Error('denied'));
    click(inviteDialog(), 'Copied');
    await until(() => within(inviteDialog()).getByRole('button', { name: 'Copy' }));
    fireEvent(inviteDialog(), new Event('cancel'));
    expect(onClose).toHaveBeenCalled();
  });

  it('deletes the invitation on Cancel, and when the codes do not match', async () => {
    const own = await owner();
    const first = renderInvite(own.relay, own.keyStore);
    await linkOf();
    click(inviteDialog(), 'Cancel');
    expect(first.onClose).toHaveBeenCalled();
    await until(() => expect(inviteKeys(own.objects)).toHaveLength(0));
    first.unmount();

    const second = renderInvite(own.relay, own.keyStore);
    const link = await linkOf();
    renderJoin(own.relay, createMemoryKeyStore(), link);
    await typeName();
    await until(() => within(inviteDialog()).getByRole('button', { name: 'They do not match' }));
    click(inviteDialog(), 'They do not match');
    expect(second.onClose).toHaveBeenCalled();
    await until(() => expect(inviteKeys(own.objects)).toHaveLength(0));
    await until(() =>
      expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('This invitation expired')
    );
  });

  it('deletes the invitation when the dialog goes away, also while it starts', async () => {
    const own = await owner();
    const first = renderInvite(own.relay, own.keyStore);
    first.unmount();
    await until(() => expect(own.objects.size).toBeGreaterThan(1));
    await until(() => expect(inviteKeys(own.objects)).toHaveLength(0));
    const second = renderInvite(own.relay, own.keyStore);
    await linkOf();
    second.unmount();
    await until(() => expect(inviteKeys(own.objects)).toHaveLength(0));
  });

  it('ends when the invitation expired, or a message is not valid', async () => {
    const own = await owner();
    const first = renderInvite(own.relay, own.keyStore);
    await linkOf();
    own.objects.delete(inviteKeys(own.objects)[0] as string);
    await until(() =>
      expect(within(inviteDialog()).getByRole('alert')).toHaveTextContent('expired')
    );
    first.unmount();

    renderInvite(own.relay, own.keyStore);
    const link = await linkOf();
    const id = link.slice(link.indexOf('=') + 1, link.lastIndexOf('.'));
    const wrong = { id, secret: newInvitation().secret };
    const { request } = await makeJoinRequest(
      wrong,
      toBase64Url(randomBytes(65)),
      toBase64Url(randomBytes(32)),
      'Tablet'
    );
    await own.relay.postInvite(id, 'request', request);
    await until(() =>
      expect(within(inviteDialog()).getByRole('alert')).toHaveTextContent('not valid')
    );
  });

  it('shows a lost connection while it waits, and ends on another relay error', async () => {
    const own = await owner();
    let status = 0;
    const relay: RelayClient = {
      ...own.relay,
      getInvite: async (...args) =>
        status ? { ok: false, status, error: 'x' } : own.relay.getInvite(...args),
    };
    renderInvite(relay, own.keyStore);
    await linkOf();
    own.failWhen(request => request.method === 'GET');
    await until(() =>
      expect(within(inviteDialog()).getByRole('alert')).toHaveTextContent('No connection')
    );
    own.failWhen(null);
    await until(() => expect(within(inviteDialog()).queryByRole('alert')).toBeNull());
    status = 500;
    await until(() =>
      expect(within(inviteDialog()).getByRole('alert')).toHaveTextContent('The sync failed')
    );
  });

  it('fails without a record, and gives the partner title at the end', async () => {
    renderInvite(createRelayHarness().relay, createMemoryKeyStore(), 'reader');
    await until(() =>
      expect(within(dialog('Invite a partner')).getByRole('alert')).toHaveTextContent('failed')
    );
    expect(within(dialog('Invite a partner')).getByRole('status')).toHaveTextContent(
      'Invite a partner'
    );
  });

  it('does not close while it adds the member, and keeps the invitation after a failed add', async () => {
    const own = await owner();
    let release: () => void = () => undefined;
    const blocked = new Promise<void>(resolve => (release = resolve));
    let block = false;
    const relay: RelayClient = {
      ...own.relay,
      putVault: async () => {
        if (block) await blocked;
        return { ok: false, status: 0, error: 'network' };
      },
    };
    const { onClose } = renderInvite(relay, own.keyStore);
    const link = await linkOf();
    renderJoin(own.relay, createMemoryKeyStore(), link);
    await typeName();
    await until(() => within(inviteDialog()).getByRole('button', { name: 'The codes match' }));
    block = true;
    click(inviteDialog(), 'The codes match');
    expect(within(inviteDialog()).queryByRole('button')).toBeNull();
    fireEvent(inviteDialog(), new Event('cancel'));
    expect(onClose).not.toHaveBeenCalled();
    release();
    await until(() =>
      expect(within(inviteDialog()).getByRole('alert')).toHaveTextContent('No connection')
    );
    expect(
      within(inviteDialog()).getByRole('button', { name: 'The codes match' })
    ).toBeInTheDocument();
  });
});

describe('JoinDialog', () => {
  it('stops when the device already syncs, when an undo copy exists or when the link is bad', async () => {
    const own = await owner();
    const first = renderJoin(own.relay, own.keyStore, '#invite=a.b');
    await until(() =>
      expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('already syncs')
    );
    fireEvent(joinDialog(), new Event('cancel'));
    expect(first.onClose).toHaveBeenCalled();
    first.unmount();

    const second = renderJoin(own.relay, createMemoryKeyStore(), '#invite=bad');
    await until(() =>
      expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('not valid')
    );
    second.unmount();

    const third = renderWithApp(
      () => <JoinDialog fragment="#invite=a.b" onClose={() => undefined} />,
      {},
      loadOf(own.relay, createMemoryKeyStore())
    );
    third.app.data.saveObservation({ date: '2026-10-01', bleeding: 'H' });
    third.app.data.importDataJson('[]');
    await until(() => expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('Undo'));
  });

  it('says when the invitation is gone, and checks again after a lost connection', async () => {
    const own = await owner();
    renderInvite(own.relay, own.keyStore);
    const link = await linkOf();
    const join = renderJoin(own.relay, createMemoryKeyStore(), link);
    await typeName();
    own.failWhen(request => request.method === 'GET');
    await until(() =>
      expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('No connection')
    );
    own.failWhen(null);
    await until(() => expect(joinDialog()).toHaveTextContent('Does the other device show'));
    click(joinDialog(), 'They do not match');
    expect(join.onClose).toHaveBeenCalled();
    await until(() => expect(inviteKeys(own.objects)).toHaveLength(0));
    join.unmount();

    const late = renderJoin(own.relay, createMemoryKeyStore(), link);
    await typeName();
    await until(() => expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('expired'));
    late.unmount();
  });
});

describe('JoinDialog, more ends', () => {
  it('stops checking when it closes during a wait', async () => {
    const own = await owner();
    renderInvite(own.relay, own.keyStore);
    const link = await linkOf();
    const relay = { ...own.relay };
    const posted = vi.spyOn(relay, 'postInvite');
    const checked = vi.spyOn(relay, 'getInvite');
    invitePoll.ms = 300;
    try {
      const join = renderJoin(relay, createMemoryKeyStore(), link);
      await typeName();
      await until(() => expect(posted).toHaveBeenCalled());
      await posted.mock.results[0]?.value;
      const calls = checked.mock.calls.length;
      join.unmount();
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(checked.mock.calls.length).toBe(calls);
    } finally {
      invitePoll.ms = 10;
    }
  });

  it('sends the name with Enter, and stops when the device joined another way meanwhile', async () => {
    const own = await owner();
    renderInvite(own.relay, own.keyStore);
    const link = await linkOf();
    const newStore = createMemoryKeyStore();
    renderJoin(own.relay, newStore, link);
    await until(() => within(joinDialog()).getByLabelText('Device name'));
    const input = within(joinDialog()).getByLabelText('Device name') as HTMLInputElement;
    input.value = 'Tablet';
    fireEvent.submit(input.form as HTMLFormElement);
    flush();
    await until(() => expect(inviteDialog()).toHaveTextContent('New device: Tablet'));
    click(inviteDialog(), 'The codes match');
    await until(() => expect(joinDialog()).toHaveTextContent('Does the other device show'));
    await newStore.save(own.record);
    click(joinDialog(), 'The codes match');
    await until(() =>
      expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('already syncs')
    );
  });

  it('stops on a relay error, and when it closes while the request goes', async () => {
    const own = await owner();
    const invite = renderInvite(own.relay, own.keyStore);
    const link = await linkOf();
    const broken: RelayClient = {
      ...own.relay,
      getInvite: async () => ({ ok: false, status: 500, error: 'x' }),
    };
    const first = renderJoin(broken, createMemoryKeyStore(), link);
    await typeName();
    await until(() =>
      expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('The sync failed')
    );
    first.unmount();

    const refused: RelayClient = {
      ...own.relay,
      postInvite: async () => ({ ok: false, status: 500, error: 'x' }),
    };
    const second = renderJoin(refused, createMemoryKeyStore(), link);
    await typeName();
    await until(() =>
      expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('The sync failed')
    );
    second.unmount();
    invite.unmount();
    renderInvite(own.relay, own.keyStore);
    const fresh = await linkOf();

    let release: (() => void) | null = null;
    const slow: RelayClient = {
      ...own.relay,
      postInvite: async (...args) => {
        await new Promise<void>(resolve => {
          release = resolve;
        });
        return own.relay.postInvite(...args);
      },
    };
    const deleteInvite = vi.spyOn(own.relay, 'deleteInvite');
    const third = renderJoin(
      { ...slow, deleteInvite: own.relay.deleteInvite },
      createMemoryKeyStore(),
      fresh
    );
    await typeName();
    fireEvent(joinDialog(), new Event('cancel'));
    third.unmount();
    await until(() => expect(release).not.toBeNull());
    (release as unknown as () => void)();
    await until(() => expect(deleteInvite).toHaveBeenCalled());
  });
});

describe('an expired sign-in', () => {
  const expired = { ok: false as const, status: 302, error: 'signIn' };

  it('gives a reload that keeps the link of the join', async () => {
    const own = await owner();
    const link = '#invite=AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const relay = { ...own.relay, postInvite: async () => expired };
    renderJoin(relay, createMemoryKeyStore(), link);
    await typeName();
    await until(() => expect(joinDialog()).toHaveTextContent('Your sign-in to this site expired'));
    click(joinDialog(), 'Reload');
    expect(signInAgain).toHaveBeenLastCalledWith(link);
  });

  it('gives a reload in the invite dialog', async () => {
    const own = await owner();
    renderInvite({ ...own.relay, putInvite: async () => expired }, own.keyStore);
    await until(() =>
      expect(inviteDialog()).toHaveTextContent('Your sign-in to this site expired')
    );
    click(inviteDialog(), 'Reload');
    expect(signInAgain).toHaveBeenLastCalledWith();
  });
});

describe('an expired sign-in after the join request', () => {
  const expired = { ok: false as const, status: 302, error: 'signIn' };

  it('adds a reload to the codes, and lets the owner try again', async () => {
    const own = await owner();
    let signedIn = false;
    const relay: RelayClient = {
      ...own.relay,
      postInvite: async (id, step, ...rest) =>
        step === 'answer' && !signedIn ? expired : own.relay.postInvite(id, step, ...rest),
    };
    renderInvite(relay, own.keyStore);
    renderJoin(own.relay, createMemoryKeyStore(), await linkOf());
    await typeName();
    await until(() => within(inviteDialog()).getByRole('button', { name: 'The codes match' }));
    click(inviteDialog(), 'The codes match');
    await until(() => within(inviteDialog()).getByRole('button', { name: 'Reload' }));
    click(inviteDialog(), 'Reload');
    expect(signInAgain).toHaveBeenLastCalledWith();
    // The user signed in with another tab
    signedIn = true;
    click(inviteDialog(), 'The codes match');
    await until(() => expect(inviteDialog()).toHaveTextContent('The device is added.'));
  });

  it('asks for a new invitation when the join starts again with a used link', async () => {
    const own = await owner();
    let signedIn = true;
    const relay: RelayClient = {
      ...own.relay,
      getInvite: async (...args) => (signedIn ? own.relay.getInvite(...args) : expired),
      deleteInvite: async (...args) => (signedIn ? own.relay.deleteInvite(...args) : expired),
    };
    renderInvite(own.relay, own.keyStore);
    const link = await linkOf();
    const first = renderJoin(relay, createMemoryKeyStore(), link);
    await typeName();
    signedIn = false;
    await until(() => within(joinDialog()).getByRole('button', { name: 'Reload' }));
    first.unmount();
    signedIn = true;
    renderJoin(relay, createMemoryKeyStore(), link);
    await typeName();
    await until(() => expect(within(joinDialog()).getByRole('alert')).toHaveTextContent('expired'));
  });
});

describe('removeDemoDays', () => {
  it('keeps the own days, and throws when the browser refuses the write', () => {
    const demo = { id: 'demo_1', date: '2026-10-01' };
    const mine = { id: 'mine', date: '2026-10-02' };
    const apply = vi.fn(() => false);
    removeDemoDays({ observations: (() => [mine]) as never, applySyncedObservations: apply });
    expect(apply).not.toHaveBeenCalled();
    expect(() =>
      removeDemoDays({
        observations: (() => [demo, mine]) as never,
        applySyncedObservations: apply,
      })
    ).toThrow('refused');
  });
});

describe('ConflictsDialog', () => {
  it('restores or dismisses each day, then closes', async () => {
    const clock = { time: 5, counter: 0, member: 'm' };
    storeObservations([{ id: 'a', date: '2026-10-01', bleeding: 'H', notes: 'cramps' }]);
    localStorage.setItem(
      STORAGE_SYNC_CONFLICTS_KEY,
      serializeConflicts([
        { date: '2026-10-01', day: { bleeding: 'M', notes: 'other' }, clock },
        { date: '2026-10-02', day: null, clock },
        { date: '2026-10-03', day: {}, clock },
      ])
    );
    const onClose = vi.fn();
    const { app } = renderWithApp(
      () => <ConflictsDialog onClose={onClose} />,
      {},
      loadOf(createRelayHarness().relay, createMemoryKeyStore())
    );
    const list = screen.getByRole('list');
    expect(list).toHaveTextContent('M · other');
    expect(list).toHaveTextContent('H · cramps');
    expect(list).toHaveTextContent('Deleted day');
    expect(list).toHaveTextContent('No code');
    expect(list).toHaveTextContent('No observation');
    const [first, second] = within(list).getAllByRole('listitem') as HTMLElement[];
    click(first as HTMLElement, 'Restore');
    expect(within(second as HTMLElement).getByRole('button', { name: 'Dismiss' })).toBeDisabled();
    await until(() => expect(app.sync.conflicts()).toHaveLength(2));
    expect(app.data.observations()[0]?.bleeding).toBe('M');
    fireEvent(dialog('Days to check'), new Event('cancel'));
    click(dialog('Days to check'), 'Close');
    expect(onClose).toHaveBeenCalledTimes(2);
    for (const left of [1, 0]) {
      const [item] = within(screen.getByRole('list')).getAllByRole('listitem');
      click(item as HTMLElement, 'Dismiss');
      await until(() => expect(app.sync.conflicts()).toHaveLength(left));
    }
    await until(() => expect(onClose).toHaveBeenCalledTimes(3));
  });
});
