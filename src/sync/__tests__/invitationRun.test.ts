import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invitationHost } from '../../test/joinMember';
import { createMemoryKeyStore, createRelayHarness } from '../../test/relayHarness';
import { createVault } from '../deviceVault';
import { JoinStop, invitePoll, runInvite, runJoin } from '../invitationRun';
import type { InviteStep, JoinRules, JoinStep } from '../invitationRun';
import type { KeyStore } from '../keyStore';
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

const freeRules: JoinRules = { check: async () => undefined, prepare: () => undefined };

const startInvite = (relay: RelayClient, keyStore: KeyStore) => {
  const view = watch<InviteStep>();
  const host = { ...invitationHost(relay, keyStore), log: vi.fn(), syncNow: vi.fn(async () => 0) };
  const run = runInvite({ host, role: 'reader', appUrl: 'https://app.example/', ...view });
  return { ...view, ...run, host };
};
const startJoin = (relay: RelayClient, link: string, rules = freeRules) => {
  const keyStore = createMemoryKeyStore();
  const view = watch<JoinStep>();
  const host = { ...invitationHost(relay, keyStore), log: vi.fn(), syncNow: vi.fn(async () => 0) };
  const fragment = link.slice(link.indexOf('#'));
  const run = runJoin({ host, fragment, rules, ...view });
  return { ...view, ...run, host, keyStore };
};

/** Runs the two sides until both ask for the codes. */
const untilCodes = async (
  relay: RelayClient,
  ownerStore: KeyStore,
  joinRelay = relay,
  rules?: JoinRules
) => {
  const invite = startInvite(relay, ownerStore);
  const { link } = await invite.reach('waiting');
  const join = startJoin(joinRelay, link, rules);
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
    expect(join.host.log).toHaveBeenCalledExactlyOnceWith({ kind: 'joined' });
    expect(invite.host.syncNow).toHaveBeenCalledOnce();
    expect(join.host.syncNow).toHaveBeenCalledOnce();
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

  it('checks the rules of the device again before the save, and deletes the invitation', async () => {
    const { relay, ownerStore, invites } = await setup();
    const prepare = vi.fn();
    const check = vi.fn(async () => undefined);
    const rules: JoinRules = { check, prepare };
    const { invite, join, atOwner, atNewDevice } = await untilCodes(
      relay,
      ownerStore,
      relay,
      rules
    );
    atOwner.approve();
    await invite.reach('done');
    expect(check).toHaveBeenCalledOnce();
    check.mockRejectedValueOnce(new JoinStop('alreadySynced'));
    atNewDevice.accept();
    expect(await join.reach('end')).toEqual({ kind: 'end', message: 'alreadySynced' });
    expect(prepare).not.toHaveBeenCalled();
    expect(await join.keyStore.load()).toBeNull();
    expect(join.host.log).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(invites()).toEqual([]));
  });
});
