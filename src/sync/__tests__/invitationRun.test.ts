import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inviteHost, joinDevice } from '../../test/joinMember';
import { createMemoryKeyStore, createRelayHarness } from '../../test/relayHarness';
import { createVault, openSession } from '../deviceVault';
import { JoinStop, invitePoll, runInvite, runJoin } from '../invitationRun';
import type { InviteStep, JoinDevice, JoinStep } from '../invitationRun';
import type { DeviceRecord, KeyStore } from '../keyStore';
import type { RelayClient } from '../relayClient';

const setup = async () => {
  const harness = createRelayHarness();
  const ownerStore = createMemoryKeyStore();
  const { record } = await createVault(harness.relay, ownerStore, 'Phone');
  const invites = () => [...harness.objects.keys()].filter(key => key.startsWith('invites/'));
  return { ...harness, ownerStore, record, invites };
};

type Of<Step extends { kind: string }, Kind> = Extract<Step, { kind: Kind }>;

/** Keeps the steps of a run, and waits for one of them. */
const watch = <Step extends { kind: string }>() => {
  const steps: Step[] = [];
  const problems: (string | null)[] = [];
  return {
    steps,
    problems,
    kinds: () => steps.map(step => step.kind),
    onStep: (step: Step) => void steps.push(step),
    onProblem: (problem: string | null) => void problems.push(problem),
    reach: <Kind extends Step['kind']>(kind: Kind) =>
      vi.waitFor(
        () => {
          const last = steps.at(-1);
          expect(last?.kind).toBe(kind);
          return last as Of<Step, Kind>;
        },
        { interval: 1, timeout: 3000 }
      ),
  };
};

const watchedInviteHost = (relay: RelayClient, keyStore: KeyStore) => {
  const host = inviteHost(relay, keyStore);
  const locked = vi.fn();
  const withSync: typeof host.withSync = action => {
    locked();
    return host.withSync(action);
  };
  return { ...host, locked, withSync, log: vi.fn(), syncNow: vi.fn(async () => 0) };
};

const startInvite = (relay: RelayClient, keyStore: KeyStore) => {
  const view = watch<InviteStep>();
  const host = watchedInviteHost(relay, keyStore);
  const run = runInvite({ host, role: 'reader', appUrl: 'https://app.example/', ...view });
  return { ...view, ...run, host };
};
const startJoin = (relay: RelayClient, link: string, changes: Partial<JoinDevice> = {}) => {
  const keyStore = createMemoryKeyStore();
  const view = watch<JoinStep>();
  const device = { ...joinDevice(relay, keyStore), ...changes };
  const enter = vi.spyOn(device, 'enter');
  const services = async () => ({ relay, keyStore });
  const run = runJoin({ services, fragment: link.slice(link.indexOf('#')), device, ...view });
  return { ...view, ...run, enter, keyStore };
};

/** Runs the two sides until both ask for the codes. */
const untilCodes = async (
  relay: RelayClient,
  ownerStore: KeyStore,
  joinRelay = relay,
  changes?: Partial<JoinDevice>
) => {
  const invite = startInvite(relay, ownerStore);
  const { link } = await invite.reach('waiting');
  const join = startJoin(joinRelay, link, changes);
  (await join.reach('name')).submit('Tablet');
  const [atOwner, atNewDevice] = await Promise.all([
    invite.reach('confirm'),
    join.reach('confirm'),
  ]);
  return { invite, join, atOwner, atNewDevice };
};
const someChecks = () => new Promise(resolve => setTimeout(resolve, 30));

describe('a running invitation', () => {
  beforeEach(() => {
    invitePoll.ms = 1;
  });
  afterEach(() => {
    invitePoll.ms = 3_000;
  });

  it('adds the device, and gives each step to the two sides', async () => {
    const { relay, ownerStore, invites } = await setup();
    const { invite, join, atOwner, atNewDevice } = await untilCodes(relay, ownerStore);
    expect(atOwner).toMatchObject({ code: atNewDevice.code, name: 'Tablet' });
    atNewDevice.accept();
    expect(join.steps.at(-1)).toMatchObject({ kind: 'joining', finishing: false });
    atOwner.approve();
    await join.reach('done');
    await invite.reach('done');
    expect(invite.kinds()).toEqual(['waiting', 'confirm', 'adding', 'done']);
    expect(join.kinds()).toEqual(['name', 'waiting', 'confirm', 'joining', 'joining', 'done']);
    expect(join.steps.at(-2)).toMatchObject({ finishing: true });
    expect(invite.host.log).toHaveBeenCalledExactlyOnceWith({ kind: 'invited', reason: 'Tablet' });
    expect(invite.host.syncNow).toHaveBeenCalledOnce();
    // The start and the add never run together with a sync
    expect(invite.host.locked).toHaveBeenCalledTimes(2);
    expect(join.enter).toHaveBeenCalledOnce();
    expect(await join.keyStore.load()).toMatchObject({ role: 'reader' });
    expect(invites()).toEqual([]);
  });

  it('sends each message one time, in the sequence of the protocol', async () => {
    const { relay, ownerStore } = await setup();
    const sent: string[] = [];
    const traced: RelayClient = {
      ...relay,
      putInvite: (...args) => {
        sent.push('put');
        return relay.putInvite(...args);
      },
      postInvite: (id, step, message, token) => {
        sent.push(`${step}: ${Object.keys(message as object).join(' ')}`);
        return relay.postInvite(id, step, message, token);
      },
      deleteInvite: (...args) => {
        sent.push('delete');
        return relay.deleteInvite(...args);
      },
    };
    const { invite, join, atOwner, atNewDevice } = await untilCodes(traced, ownerStore);
    atOwner.approve();
    await invite.reach('done');
    await someChecks();
    expect(join.steps.at(-1)?.kind).toBe('confirm');
    atNewDevice.accept();
    // The answer is here: the keys save, and the user cannot cancel
    expect(join.steps.at(-1)).toMatchObject({ kind: 'joining', finishing: true });
    await join.reach('done');
    invite.stop();
    join.stop();
    expect(sent).toEqual([
      'put',
      'request: publicKey tokenHash nonceHash name mac',
      'offer: nonce vaultId signingPublicKey',
      'reveal: nonce',
      'answer: content signature',
      'delete',
    ]);
  });

  it('deletes the invitation one time when the owner stops, and gives no more steps', async () => {
    const { relay, ownerStore, invites } = await setup();
    const deleted = vi.spyOn(relay, 'deleteInvite');
    const { invite, join } = await untilCodes(relay, ownerStore);
    invite.stop();
    invite.stop();
    expect(deleted).toHaveBeenCalledOnce();
    expect(await join.reach('end')).toEqual({ kind: 'end', message: 'expired' });
    expect(invites()).toEqual([]);
    expect(invite.steps.at(-1)?.kind).toBe('confirm');
  });

  it('does not join when the user cancels while the answer comes', async () => {
    const { relay, ownerStore } = await setup();
    let holding = false;
    let release: () => void = () => undefined;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    let answers = 0;
    const slow: RelayClient = {
      ...relay,
      getInvite: async (...args) => {
        const result = await relay.getInvite(...args);
        if (holding && result.ok && 'answer' in JSON.parse(result.text)) {
          answers += 1;
          await held;
        }
        return result;
      },
    };
    const { invite, join, atOwner, atNewDevice } = await untilCodes(relay, ownerStore, slow);
    atNewDevice.accept();
    holding = true;
    atOwner.approve();
    await invite.reach('done');
    await vi.waitFor(() => expect(answers).toBe(1));
    join.stop();
    release();
    await someChecks();
    expect(await join.keyStore.load()).toBeNull();
    expect(join.steps.at(-1)).toMatchObject({ kind: 'joining', finishing: false });
    expect(answers).toBe(1);
  });

  it('keeps the invitation after a failed add, so that the owner tries again', async () => {
    const { relay, ownerStore, failWhen } = await setup();
    const { invite, join, atOwner, atNewDevice } = await untilCodes(relay, ownerStore);
    atNewDevice.accept();
    failWhen(request => request.url.endsWith('/answer'));
    atOwner.approve();
    const again = await invite.reach('confirm');
    expect(again.code).toBe(atOwner.code);
    expect(invite.problems.at(-1)).toBe('noConnection');
    failWhen(null);
    again.approve();
    await join.reach('done');
    await invite.reach('done');
    expect(invite.problems.at(-1)).toBeNull();
  });

  it('checks again after a lost connection, on the two sides', async () => {
    const { relay, ownerStore, failWhen } = await setup();
    const invite = startInvite(relay, ownerStore);
    const { link } = await invite.reach('waiting');
    const join = startJoin(relay, link);
    (await join.reach('name')).submit('Tablet');
    failWhen(request => request.method === 'GET');
    await vi.waitFor(() => {
      expect(invite.problems.at(-1)).toBe('noConnection');
      expect(join.problems.at(-1)).toBe('noConnection');
    });
    failWhen(null);
    await invite.reach('confirm');
    await join.reach('confirm');
    expect(invite.problems.at(-1)).toBeNull();
    expect(join.problems.at(-1)).toBeNull();
  });

  it('stops before the name when the device cannot join', async () => {
    const { relay } = await setup();
    const check = async () => {
      throw new JoinStop('alreadySynced');
    };
    const join = startJoin(relay, '#invite=a.b', { check });
    expect(await join.reach('end')).toEqual({ kind: 'end', message: 'alreadySynced' });
    expect(join.kinds()).toEqual(['end']);
  });

  it('deletes the invitation when the device cannot join any more at the save', async () => {
    const { relay, ownerStore, invites } = await setup();
    const enter = async () => {
      throw new JoinStop('alreadySynced');
    };
    const { invite, join, atOwner, atNewDevice } = await untilCodes(relay, ownerStore, relay, {
      enter,
    });
    atOwner.approve();
    await invite.reach('done');
    atNewDevice.accept();
    expect(await join.reach('end')).toEqual({ kind: 'end', message: 'alreadySynced' });
    expect(await join.keyStore.load()).toBeNull();
    await vi.waitFor(() => expect(invites()).toEqual([]));
  });

  it('ignores an answer of the user after the stop', async () => {
    const { relay, ownerStore } = await setup();
    const { invite, join, atOwner, atNewDevice } = await untilCodes(relay, ownerStore);
    atOwner.approve();
    await invite.reach('done');
    await someChecks();
    join.stop();
    atNewDevice.accept();
    await someChecks();
    expect(await join.keyStore.load()).toBeNull();
    expect(join.enter).not.toHaveBeenCalled();

    const written = vi.spyOn(relay, 'putVault');
    const second = await untilCodes(relay, ownerStore);
    second.invite.stop();
    second.atOwner.approve();
    await someChecks();
    expect(second.invite.host.locked).toHaveBeenCalledOnce();
    expect(written).not.toHaveBeenCalled();

    const third = startInvite(relay, ownerStore);
    const late = startJoin(relay, (await third.reach('waiting')).link);
    const { submit } = await late.reach('name');
    const posted = vi.spyOn(relay, 'postInvite');
    late.stop();
    submit('Tablet');
    await someChecks();
    expect(posted).not.toHaveBeenCalled();
    third.stop();
  });

  it('gives no step and no problem when an add ends after the stop', async () => {
    const { relay, ownerStore } = await setup();
    let release: () => void = () => undefined;
    const slow: RelayClient = {
      ...relay,
      putVault: async () => {
        await new Promise<void>(resolve => {
          release = resolve;
        });
        return { ok: false, status: 0, error: 'network' };
      },
    };
    const { invite, atOwner } = await untilCodes(slow, ownerStore, relay);
    atOwner.approve();
    await invite.reach('adding');
    await someChecks();
    const problems = invite.problems.length;
    invite.stop();
    release();
    await someChecks();
    expect(invite.steps.at(-1)?.kind).toBe('adding');
    expect(invite.problems).toHaveLength(problems);
  });

  /** A relay that holds each vault write until `release()`, then writes or fails. */
  const slowVault = (relay: RelayClient, fails: boolean) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    const putVault: RelayClient['putVault'] = async (...args) => {
      await held;
      return fails ? { ok: false, status: 0, error: 'network' } : relay.putVault(...args);
    };
    const slow = { ...relay, putVault: vi.fn(putVault) };
    return { slow, release: () => release() };
  };

  it('ends an add that started before the stop, so that the new device joins', async () => {
    const { relay, ownerStore, record, invites } = await setup();
    const { slow, release } = slowVault(relay, false);
    const deleted = vi.spyOn(slow, 'deleteInvite');
    const { invite, join, atOwner, atNewDevice } = await untilCodes(slow, ownerStore, relay);
    atNewDevice.accept();
    atOwner.approve();
    await vi.waitFor(() => expect(slow.putVault).toHaveBeenCalled());
    invite.stop();
    await someChecks();
    expect(invites()).toHaveLength(1);
    release();
    await join.reach('done');
    expect(await join.keyStore.load()).toMatchObject({ vaultId: record.vaultId });
    await vi.waitFor(() =>
      expect(invite.host.log).toHaveBeenCalledExactlyOnceWith({ kind: 'invited', reason: 'Tablet' })
    );
    expect(invite.steps.at(-1)?.kind).toBe('adding');
    // Only the new device deletes the invitation
    expect(deleted).not.toHaveBeenCalled();
    expect(invites()).toEqual([]);
  });

  it('deletes the invitation when an add fails after the stop', async () => {
    const { relay, ownerStore, invites } = await setup();
    const { slow, release } = slowVault(relay, true);
    const deleted = vi.spyOn(slow, 'deleteInvite');
    const { invite, join, atOwner } = await untilCodes(slow, ownerStore, relay);
    atOwner.approve();
    await vi.waitFor(() => expect(slow.putVault).toHaveBeenCalled());
    invite.stop();
    invite.stop();
    expect(deleted).not.toHaveBeenCalled();
    release();
    expect(await join.reach('end')).toEqual({ kind: 'end', message: 'expired' });
    expect(deleted).toHaveBeenCalledOnce();
    expect(invites()).toEqual([]);
    expect(invite.host.log).not.toHaveBeenCalled();
  });

  /** A relay whose first call of a function works, but loses the response. */
  const losesFirst = <Name extends 'putVault' | 'postInvite'>(
    relay: RelayClient,
    name: Name,
    select: (...args: Parameters<RelayClient[Name]>) => boolean = () => true
  ): RelayClient => {
    let lost = false;
    const call = relay[name] as (...args: unknown[]) => ReturnType<RelayClient[Name]>;
    return {
      ...relay,
      [name]: async (...args: Parameters<RelayClient[Name]>) => {
        const result = await call(...args);
        if (lost || !select(...args)) return result;
        lost = true;
        return { ok: false, status: 0, error: 'network' };
      },
    };
  };

  it.each([
    ['of the vault write', (relay: RelayClient) => losesFirst(relay, 'putVault')],
    [
      'of the answer',
      (relay: RelayClient) => losesFirst(relay, 'postInvite', (_, step) => step === 'answer'),
    ],
  ])('adds the device one time when the response %s is lost', async (_, lossy) => {
    const { relay, ownerStore } = await setup();
    const { invite, join, atOwner, atNewDevice } = await untilCodes(
      lossy(relay),
      ownerStore,
      relay
    );
    atOwner.approve();
    invite.stop();
    await vi.waitFor(() => expect(invite.host.log).toHaveBeenCalledOnce());
    atNewDevice.accept();
    await join.reach('done');
    const session = await openSession(relay, ownerStore, (await ownerStore.load()) as DeviceRecord);
    // The owner, its recovery code and the new device
    expect(session.header.keyring).toHaveLength(3);
  });

  it('does not add a device after another tab turned the sync off', async () => {
    const { relay, ownerStore } = await setup();
    const { invite, atOwner } = await untilCodes(relay, ownerStore);
    const written = vi.spyOn(relay, 'putVault');
    await ownerStore.clear();
    atOwner.approve();
    await vi.waitFor(() => expect(invite.problems.at(-1)).toBe('failed'));
    expect(written).not.toHaveBeenCalled();
    expect(await ownerStore.load()).toBeNull();
  });

  it('ends a save that started before the stop, also after a lost connection', async () => {
    const { relay, ownerStore } = await setup();
    let release: () => void = () => undefined;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    let reads = 0;
    const slow: RelayClient = {
      ...relay,
      getVault: async (...args) => {
        reads += 1;
        if (reads === 1) return { ok: false, status: 0, error: 'network' };
        await held;
        return relay.getVault(...args);
      },
    };
    const deleted = vi.spyOn(slow, 'deleteInvite');
    const { invite, join, atOwner, atNewDevice } = await untilCodes(relay, ownerStore, slow);
    atOwner.approve();
    await invite.reach('done');
    atNewDevice.accept();
    await vi.waitFor(() => expect(reads).toBe(2));
    join.stop();
    await someChecks();
    expect(deleted).not.toHaveBeenCalled();
    release();
    await vi.waitFor(async () => expect(await join.keyStore.load()).not.toBeNull());
    await someChecks();
    expect(deleted).toHaveBeenCalledOnce();
  });

  it('counts the add as done when the new device used the answer before the next try', async () => {
    const { relay, ownerStore, invites } = await setup();
    const lossy = losesFirst(relay, 'postInvite', (_, step) => step === 'answer');
    let answers = 0;
    const waits: RelayClient = {
      ...lossy,
      postInvite: async (id, step, ...rest) => {
        if (step === 'answer') answers += 1;
        return lossy.postInvite(id, step, ...rest);
      },
      // The next try starts when the new device deleted the invitation
      getInvite: async (...args) => {
        if (answers > 0) await vi.waitFor(() => expect(invites()).toEqual([]), { timeout: 3000 });
        return relay.getInvite(...args);
      },
    };
    const { invite, join, atOwner, atNewDevice } = await untilCodes(waits, ownerStore, relay);
    atNewDevice.accept();
    atOwner.approve();
    await join.reach('done');
    await invite.reach('done');
    expect(answers).toBe(1);
    expect(invite.problems.at(-1)).toBeNull();
  });

  it('counts the add as done when the new device uses the answer during the next try', async () => {
    const { relay, ownerStore, objects, invites } = await setup();
    const lossy = losesFirst(relay, 'postInvite', (_, step) => step === 'answer');
    let answers = 0;
    const late: RelayClient = {
      ...lossy,
      postInvite: async (id, step, ...rest) => {
        if (step === 'answer') answers += 1;
        if (answers === 2) for (const key of invites()) objects.delete(key);
        return lossy.postInvite(id, step, ...rest);
      },
    };
    const { invite, atOwner } = await untilCodes(late, ownerStore, relay);
    atOwner.approve();
    await vi.waitFor(() => expect(answers).toBe(2));
    await invite.reach('done');
    expect(invite.problems.at(-1)).toBeNull();
  });

  it('tries 3 times with a wait, tells the problem meanwhile, then lets the owner decide', async () => {
    const { relay, ownerStore } = await setup();
    const answers: number[] = [];
    let error = { ok: false as const, status: 0, error: 'network' };
    const down: RelayClient = {
      ...relay,
      postInvite: async (id, step, ...rest) => {
        if (step !== 'answer') return relay.postInvite(id, step, ...rest);
        answers.push(performance.now());
        return error;
      },
    };
    const { invite, atOwner } = await untilCodes(down, ownerStore, relay);
    invitePoll.ms = 40;
    atOwner.approve();
    await vi.waitFor(() => expect(invite.problems.at(-1)).toBe('noConnection'));
    expect(invite.steps.at(-1)?.kind).toBe('adding');
    const again = await invite.reach('confirm');
    expect(answers).toHaveLength(3);
    expect((answers[2] as number) - (answers[0] as number)).toBeGreaterThan(70);

    // Another failure gets one try only
    error = { ok: false, status: 500, error: 'x' };
    again.approve();
    await invite.reach('confirm');
    expect(invite.problems.at(-1)).toBe('failed');
    expect(answers).toHaveLength(4);
  });

  it('does not add a device when another tab joined a different chart', async () => {
    const { relay, ownerStore, record } = await setup();
    const { invite, atOwner } = await untilCodes(relay, ownerStore);
    const other = { ...record, memberId: 'other' };
    await ownerStore.save(other);
    atOwner.approve();
    await vi.waitFor(() => expect(invite.problems.at(-1)).toBe('failed'));
    expect(await ownerStore.load()).toEqual(other);
  });
});
