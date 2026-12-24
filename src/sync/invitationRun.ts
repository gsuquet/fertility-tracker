/** An invitation that runs on one device: it checks the relay, tries again, cleans up and tells its step. */
import type { ActivityEntry } from '../domain/sync/activity';
import { failureOf } from '../utils/syncFailure';
import type { SyncFailure } from '../utils/syncFailure';
import type { VaultError } from './deviceVault';
import type { DeviceRecord, KeyStore } from './keyStore';
import type { RelayClient } from './relayClient';

/** The time between two checks of an invitation on the relay. Tests make it short. */
export const invitePoll = { ms: 3_000 };

interface Services {
  relay: RelayClient;
  keyStore: KeyStore;
}

/** The parts of the sync of the device that an invitation uses. */
export interface InvitationHost {
  services: () => Promise<Services>;
  /** Runs an action when no sync runs. */
  withSync: <T>(action: (services: Services) => Promise<T>) => Promise<T>;
  log: (entry: Omit<ActivityEntry, 'at'>) => void;
  syncNow: () => Promise<unknown>;
}

/** What the dialog shows. After `stop()`, no step and no problem comes. */
interface View<Step> {
  onStep: (step: Step) => void;
  /** A failure that the user or the next check can repair, or null when it is over. */
  onProblem: (problem: SyncFailure | null) => void;
}

export interface InvitationRun {
  /**
   * Stops the checks, and deletes an invitation that is not used, so that the other device stops.
   * An add or a save that started continues.
   */
  stop: () => void;
}

export type InviteStep =
  | { kind: 'start' }
  | { kind: 'waiting'; link: string }
  /** `approve` adds the device. After a failure, this step comes again with the same code. */
  | { kind: 'confirm'; code: string; name: string; approve: () => void }
  | { kind: 'adding'; code: string; name: string }
  | { kind: 'done' }
  | { kind: 'end'; message: SyncFailure | 'expired' | 'refused' };

export type JoinEnd =
  SyncFailure | 'expired' | 'refused' | 'alreadySynced' | 'undoFirst' | 'badLink';
export type JoinStep =
  | { kind: 'checking' | 'waiting' | 'done' }
  | { kind: 'name'; submit: (name: string) => void }
  | { kind: 'confirm'; code: string; accept: () => void }
  /** Finishing is true while the keys of the chart save: the user cannot cancel then. */
  | { kind: 'joining'; code: string; finishing: boolean }
  | { kind: 'end'; message: JoinEnd };

/** A failure of the join that is not a failure of the relay. */
export class JoinStop extends Error {
  constructor(readonly reason: JoinEnd) {
    super(reason);
  }
}

/** The rules of the device for a join. */
export interface JoinRules {
  /** Throws a `JoinStop` when the device cannot join. It runs at the start and before the save. */
  check: (keyStore: KeyStore) => Promise<void>;
  /** Prepares the data of the device, just before the save. */
  prepare: () => void;
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** True for a failure that the next check can repair: no connection, or no relay yet. */
const isTemporary = (failure: SyncFailure) =>
  failure === 'noConnection' || failure === 'unavailable';

/** The parts that are the same on the two devices. */
function newRun<Step>({ onStep, onProblem }: View<Step>) {
  let open = true;
  let deleteInvite: (() => unknown) | null = null;
  const show = (step: Step) => {
    if (open) onStep(step);
  };
  const problem = (failure: SyncFailure | null) => {
    if (open) onProblem(failure);
  };
  const stop = () => {
    open = false;
    deleteInvite?.();
    deleteInvite = null;
  };
  return {
    show,
    problem,
    stop,
    /** An answer of the user. After `stop()`, it does nothing. */
    whileOpen:
      <Args extends unknown[]>(answer: (...args: Args) => void) =>
      (...args: Args) => {
        if (open) answer(...args);
      },
    /** The invitation is on the relay: `stop()` deletes it one time. */
    made: (remove: () => unknown) => {
      deleteInvite = remove;
      if (!open) stop();
    },
    /** The invitation is used: nothing to delete. */
    used: () => {
      deleteInvite = null;
    },
    end: (step: Step) => {
      show(step);
      stop();
    },
    /** Checks until there is a result. Gives null after `stop()`. */
    poll: async <T>(check: () => Promise<T | null>): Promise<T | null> => {
      for (;;) {
        await wait(invitePoll.ms);
        if (!open) return null;
        try {
          const result = await check();
          problem(null);
          if (result && open) return result;
        } catch (error) {
          const failure = failureOf(error);
          if (!isTemporary(failure)) throw error;
          problem(failure);
        }
      }
    },
  };
}

/** Invites a device of the user, or a partner who only reads the chart. */
export function runInvite(
  options: { host: InvitationHost; role: DeviceRecord['role']; appUrl: string } & View<InviteStep>
): InvitationRun {
  const { host, role, appUrl } = options;
  const run = newRun(options);

  const start = async () => {
    const flow = await import('./invitationFlow');
    const { inviteLink } = await import('../domain/vault/invitation');
    const { relay, record, owner } = await host.withSync(async services => {
      const loaded = await services.keyStore.load();
      if (!loaded) throw new Error('No device record');
      const made = await flow.startInvitation(services.relay, services.keyStore, loaded, role);
      return { relay: services.relay, record: loaded, owner: made };
    });
    run.made(() => relay.deleteInvite(owner.invitation.id, record.token));
    run.show({ kind: 'waiting', link: inviteLink(appUrl, owner.invitation) });

    const check = await run.poll(async () => {
      const result = await flow.checkAsOwner(relay, record, owner);
      return result.status === 'waiting' ? null : result;
    });
    if (!check) return;
    if (check.status !== 'confirm') return run.end({ kind: 'end', message: check.status });

    const { code, name } = check;
    // A failed add keeps the invitation: the owner can try again
    const approve = async () => {
      run.show({ kind: 'adding', code, name });
      run.problem(null);
      try {
        await host.withSync(services =>
          flow.approveInvitation(services.relay, services.keyStore, record, owner)
        );
        run.used();
        run.show({ kind: 'done' });
        host.log({ kind: 'invited', reason: name });
        void host.syncNow();
      } catch (error) {
        run.problem(failureOf(error));
        ask();
      }
    };
    const ask = () =>
      run.show({ kind: 'confirm', code, name, approve: run.whileOpen(() => void approve()) });
    ask();
  };

  start().catch(error => run.end({ kind: 'end', message: failureOf(error) }));
  return { stop: run.stop };
}

/** Joins the chart of an invitation link: `#invite=<id>.<secret>`. */
export function runJoin(
  options: { host: InvitationHost; fragment: string; rules: JoinRules } & View<JoinStep>
): InvitationRun {
  const { host, fragment, rules } = options;
  const run = newRun(options);

  const start = async () => {
    const { relay, keyStore } = await host.services();
    await rules.check(keyStore);
    const { parseInviteFragment } = await import('../domain/vault/invitation');
    const invitation = parseInviteFragment(fragment);
    if (!invitation) throw new JoinStop('badLink');
    const flow = await import('./invitationFlow');
    const name = await new Promise<string>(resolve => {
      const submit = run.whileOpen((typed: string) => {
        run.show({ kind: 'waiting' });
        resolve(typed);
      });
      run.show({ kind: 'name', submit });
    });
    // 404: it expired, or the owner device stopped it. 409: a device used the link already
    const join = await flow.startJoin(relay, invitation, name).catch((error: unknown) => {
      const status = (error as VaultError).detail?.status;
      throw status === 404 || status === 409 ? new JoinStop('expired') : error;
    });
    run.made(() => relay.deleteInvite(invitation.id, join.token));

    // The user can confirm the codes before or after the answer of the owner device
    let asked = false;
    let answered = false;
    let confirm!: () => void;
    const confirmed = new Promise<void>(resolve => {
      confirm = resolve;
    });
    const ask = (code: string) => {
      if (asked) return;
      asked = true;
      const accept = run.whileOpen(() => {
        run.show({ kind: 'joining', code, finishing: answered });
        confirm();
      });
      run.show({ kind: 'confirm', code, accept });
    };
    const check = await run.poll(async () => {
      const result = await flow.checkAsNewDevice(relay, join);
      if (result.status === 'waiting') return null;
      if (!('code' in result)) return result;
      answered = result.status === 'answered';
      ask(result.code);
      return result.status === 'answered' ? result : null;
    });
    if (!check) return;
    if (check.status !== 'answered') return run.end({ kind: 'end', message: check.status });
    await confirmed;

    run.show({ kind: 'joining', code: check.code, finishing: true });
    await host.withSync(async services => {
      await rules.check(services.keyStore);
      rules.prepare();
      await flow.finishJoin(services.relay, services.keyStore, join, check.offer, check.content);
    });
    run.used();
    run.show({ kind: 'done' });
    host.log({ kind: 'joined' });
    void host.syncNow();
  };

  start().catch(error =>
    run.end({
      kind: 'end',
      message: error instanceof JoinStop ? error.reason : failureOf(error),
    })
  );
  return { stop: run.stop };
}
