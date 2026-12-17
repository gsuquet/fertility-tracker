import { For, Show, createSignal, onSettled } from 'solid-js';
import { isUserObservation } from '../../domain/backupReminder';
import { formatCodeString } from '../../domain/codeParser';
import { cleanDeviceName } from '../../domain/vault/deviceName';
import type { AnswerContent, Offer } from '../../domain/vault/invitation';
import type { SyncConflict } from '../../domain/sync/merge';
import type { VaultError } from '../../sync/deviceVault';
import type { JoinState, OwnerInvitation } from '../../sync/invitationFlow';
import type { DeviceRecord } from '../../sync/keyStore';
import type { ObservationInput } from '../../types/crms';
import { failureOf } from '../../utils/syncFailure';
import type { SyncFailure } from '../../utils/syncFailure';
import { useApp } from '../app/context';
import type { CycleData } from '../state/cycleData';
import { Field, QrCode, StepDialog, codeText, invitePoll, isTemporary, useCopy } from './parts';
import type { StepAction } from './parts';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const appUrl = () => `${window.location.origin}${window.location.pathname}`;

/** Removes the demo days before the device joins a chart. Throws when the browser refuses. */
export function removeDemoDays(data: Pick<CycleData, 'observations' | 'applySyncedObservations'>) {
  const list = data.observations();
  const kept = list.filter(isUserObservation);
  if (kept.length === list.length) return;
  if (!data.applySyncedObservations(kept, false)) throw new Error('The browser refused the write');
}

type InviteStep =
  | { kind: 'start' }
  | { kind: 'waiting'; link: string }
  | { kind: 'confirm' | 'adding'; code: string; name: string }
  | { kind: 'done' }
  | { kind: 'end'; message: SyncFailure | 'expired' | 'refused' };

/** Invites a device of the user, or a partner who only reads the chart. */
export function InviteDialog(props: { invited: DeviceRecord['role']; onClose: () => void }) {
  const { i18n, sync } = useApp();
  const s = () => i18n.dict().sync;
  const [step, setStep] = createSignal<InviteStep>({ kind: 'start' });
  const [problem, setProblem] = createSignal<SyncFailure | null>(null);
  const { copied, copy } = useCopy();
  let started: { record: DeviceRecord; owner: OwnerInvitation } | null = null;
  // True when the invitation is used or deleted: nothing to delete on the relay
  let finished = false;
  let open = true;

  /** Deletes the invitation on the relay one time, so that the new device stops. */
  const stop = () => {
    const made = started;
    if (!made || finished) return;
    finished = true;
    void sync
      .services()
      .then(({ relay }) => relay.deleteInvite(made.owner.invitation.id, made.record.token));
  };
  const end = (message: Extract<InviteStep, { kind: 'end' }>['message']) => {
    stop();
    setStep({ kind: 'end', message });
  };

  const run = async () => {
    const flow = await import('../../sync/invitationFlow');
    const { inviteLink } = await import('../../domain/vault/invitation');
    const made = await sync.withSync(async ({ relay, keyStore }) => {
      const record = await keyStore.load();
      if (!record) throw new Error('No device record');
      return { record, owner: await flow.startInvitation(relay, keyStore, record, props.invited) };
    });
    started = made;
    if (!open) return stop();
    setStep({ kind: 'waiting', link: inviteLink(appUrl(), made.owner.invitation) });
    const { relay } = await sync.services();
    for (;;) {
      await wait(invitePoll.ms);
      if (!open) return;
      let check: Awaited<ReturnType<typeof flow.checkAsOwner>>;
      try {
        check = await flow.checkAsOwner(relay, made.record, made.owner);
      } catch (error) {
        if (!isTemporary(error)) throw error;
        setProblem(failureOf(error));
        continue;
      }
      setProblem(null);
      if (check.status === 'confirm') {
        setStep({ kind: 'confirm', code: check.code, name: check.name });
        return;
      }
      if (check.status !== 'waiting') return end(check.status);
    }
  };
  onSettled(() => {
    run().catch(error => end(failureOf(error)));
    return () => {
      open = false;
      stop();
    };
  });

  const cancel = () => {
    stop();
    props.onClose();
  };
  // A failed add keeps the invitation: the owner can try again
  const approve = async (code: string, name: string) => {
    const made = started as NonNullable<typeof started>;
    setStep({ kind: 'adding', code, name });
    setProblem(null);
    try {
      const { approveInvitation } = await import('../../sync/invitationFlow');
      await sync.withSync(({ relay, keyStore }) =>
        approveInvitation(relay, keyStore, made.record, made.owner)
      );
      finished = true;
      setStep({ kind: 'done' });
      sync.log({ kind: 'invited', reason: name });
      void sync.syncNow();
    } catch (error) {
      setProblem(failureOf(error));
      setStep({ kind: 'confirm', code, name });
    }
  };

  const title = () => (props.invited === 'owner' ? s().inviteTitle : s().invitePartner);
  const close = (): StepAction => ({
    label: s().close,
    onClick: () => props.onClose(),
    primary: true,
  });
  const cancelAction = (): StepAction => ({ label: i18n.dict().app.cancel, onClick: cancel });
  const view = (): { status: string; actions: StepAction[]; alert?: string } => {
    const now = step();
    switch (now.kind) {
      case 'start':
        return { status: s().working, actions: [cancelAction()] };
      case 'adding':
        return { status: s().working, actions: [] };
      case 'waiting':
        return {
          status: s().inviteLink,
          actions: [
            cancelAction(),
            {
              label: copied() ? s().copied : s().copy,
              onClick: () => copy(now.link),
              primary: true,
            },
          ],
        };
      case 'confirm':
        return {
          status: s().inviteConfirm,
          actions: [
            { label: s().codesDiffer, onClick: cancel },
            {
              label: s().codesMatch,
              onClick: () => void approve(now.code, now.name),
              primary: true,
            },
          ],
        };
      case 'done':
        return {
          status: props.invited === 'owner' ? s().inviteDone : s().invitePartnerDone,
          actions: [close()],
        };
      default:
        return { status: title(), alert: s()[now.message], actions: [close()] };
    }
  };
  const shown = () => step() as { kind: string; link?: string; code?: string; name?: string };

  return (
    <StepDialog
      title={title()}
      status={view().status}
      alert={view().alert ?? (problem() ? s()[problem() as SyncFailure] : null)}
      actions={view().actions}
      onClose={step().kind === 'adding' ? null : cancel}
    >
      <Show when={shown().link}>
        {link => (
          <>
            <QrCode text={link()} label={s().inviteQrLabel} />
            <input
              class="sync-link"
              aria-label={s().inviteLinkLabel}
              readonly
              ref={el => {
                el.value = link();
              }}
              onFocus={e => e.currentTarget.select()}
            />
          </>
        )}
      </Show>
      <Show when={shown().code}>
        {code => (
          <>
            <p>{i18n.format(s().inviteName, { name: shown().name as string })}</p>
            <p class="sync-code">{codeText(code())}</p>
          </>
        )}
      </Show>
    </StepDialog>
  );
}

type JoinEnd = SyncFailure | 'expired' | 'refused' | 'alreadySynced' | 'undoFirst' | 'badLink';
type JoinStep =
  | { kind: 'checking' | 'name' | 'waiting' | 'done' }
  | { kind: 'confirm'; code: string }
  /** Finishing is true while the keys of the chart save: the dialog then does not close. */
  | { kind: 'joining'; code: string; finishing: boolean }
  | { kind: 'end'; message: JoinEnd };

/** A failure of the join that is not a failure of the relay. */
class JoinStop extends Error {
  constructor(readonly reason: JoinEnd) {
    super(reason);
  }
}
const endOf = (error: unknown): JoinEnd =>
  error instanceof JoinStop ? error.reason : failureOf(error);

/** Joins the chart of an invitation link: `#invite=<id>.<secret>`. */
export function JoinDialog(props: { fragment: string; onClose: () => void }) {
  const { i18n, sync, data } = useApp();
  const s = () => i18n.dict().sync;
  const [step, setStep] = createSignal<JoinStep>({ kind: 'checking' });
  const [problem, setProblem] = createSignal<SyncFailure | null>(null);
  const [nameInvalid, setNameInvalid] = createSignal(false);
  let named!: (name: string) => void;
  let join: JoinState | null = null;
  let answered: { offer: Offer; content: AnswerContent } | null = null;
  let confirmed = false;
  let finished = false;
  let open = true;
  const formId = `join-${Math.random().toString(36).slice(2)}`;

  const stop = () => {
    const state = join;
    if (!state || finished) return;
    finished = true;
    void sync.services().then(({ relay }) => relay.deleteInvite(state.invitation.id, state.token));
  };
  const end = (message: JoinEnd) => {
    stop();
    setStep({ kind: 'end', message });
  };
  const noJoin = async (keyStore: { load: () => Promise<DeviceRecord | null> }) => {
    if (await keyStore.load()) throw new JoinStop('alreadySynced');
    // No join while an undo copy exists: the copy could bring back days that the chart lost
    if (data.undoChange() !== null) throw new JoinStop('undoFirst');
  };

  /** Reads the chart with the keys of the answer, after the user confirmed the codes. */
  const finish = async (code: string) => {
    const reply = answered as NonNullable<typeof answered>;
    setStep({ kind: 'joining', code, finishing: true });
    try {
      const { finishJoin } = await import('../../sync/invitationFlow');
      await sync.withSync(async ({ relay, keyStore }) => {
        await noJoin(keyStore);
        removeDemoDays(data);
        return finishJoin(relay, keyStore, join as JoinState, reply.offer, reply.content);
      });
      finished = true;
      setStep({ kind: 'done' });
      sync.log({ kind: 'joined' });
      void sync.syncNow();
    } catch (error) {
      end(endOf(error));
    }
  };

  const run = async () => {
    const { relay, keyStore } = await sync.services();
    await noJoin(keyStore);
    const { parseInviteFragment } = await import('../../domain/vault/invitation');
    const invitation = parseInviteFragment(props.fragment);
    if (!invitation) throw new JoinStop('badLink');
    const flow = await import('../../sync/invitationFlow');
    const typed = await new Promise<string>(resolve => {
      named = resolve;
      setStep({ kind: 'name' });
    });
    // The relay has no invitation with this id: it expired, or the owner device stopped it
    const state = await flow.startJoin(relay, invitation, typed).catch((error: unknown) => {
      throw (error as VaultError).detail?.status === 404 ? new JoinStop('expired') : error;
    });
    join = state;
    if (!open) return stop();
    for (;;) {
      await wait(invitePoll.ms);
      if (!open) return;
      let check: Awaited<ReturnType<typeof flow.checkAsNewDevice>>;
      try {
        check = await flow.checkAsNewDevice(relay, state);
      } catch (error) {
        if (!isTemporary(error)) throw error;
        setProblem(failureOf(error));
        continue;
      }
      // The user cancelled while the check ran
      if (finished) return;
      setProblem(null);
      if (!('code' in check)) {
        if (check.status === 'waiting') continue;
        return end(check.status);
      }
      const { code } = check;
      if (step().kind === 'waiting') setStep({ kind: 'confirm', code });
      if (check.status === 'answered') {
        answered = { offer: check.offer, content: check.content };
        if (confirmed) void finish(code);
        return;
      }
    }
  };
  onSettled(() => {
    run().catch(error => end(endOf(error)));
    return () => {
      open = false;
      stop();
    };
  });

  const cancel = () => {
    stop();
    props.onClose();
  };
  const confirm = (code: string) => {
    confirmed = true;
    if (answered) void finish(code);
    else setStep({ kind: 'joining', code, finishing: false });
  };
  const submitName = () => {
    const form = document.getElementById(formId) as HTMLFormElement;
    const name = cleanDeviceName((form.elements.namedItem('name') as HTMLInputElement).value);
    if (name === null) {
      setNameInvalid(true);
      return;
    }
    setStep({ kind: 'waiting' });
    named(name);
  };

  const close = (): StepAction => ({
    label: s().close,
    onClick: () => props.onClose(),
    primary: true,
  });
  const cancelAction = (): StepAction => ({ label: i18n.dict().app.cancel, onClick: cancel });
  const view = (): { status: string; actions: StepAction[]; alert?: string } => {
    const now = step();
    switch (now.kind) {
      case 'checking':
        return { status: s().working, actions: [cancelAction()] };
      case 'name':
        return {
          status: s().nameNote,
          actions: [
            cancelAction(),
            { label: s().nameContinue, onClick: submitName, primary: true },
          ],
        };
      case 'waiting':
        return { status: s().joinWaiting, actions: [cancelAction()] };
      case 'confirm':
        return {
          status: s().joinConfirm,
          actions: [
            { label: s().codesDiffer, onClick: cancel },
            { label: s().codesMatch, onClick: () => confirm(now.code), primary: true },
          ],
        };
      case 'joining':
        return { status: s().working, actions: now.finishing ? [] : [cancelAction()] };
      case 'done':
        return { status: s().joinDone, actions: [close()] };
      default:
        return { status: s().joinTitle, alert: s()[now.message], actions: [close()] };
    }
  };
  const shown = () => step() as { kind: string; code?: string; finishing?: boolean };

  return (
    <StepDialog
      title={s().joinTitle}
      status={view().status}
      alert={view().alert ?? (problem() ? s()[problem() as SyncFailure] : null)}
      actions={view().actions}
      onClose={shown().finishing ? null : cancel}
    >
      <Show when={step().kind === 'name'}>
        <form
          id={formId}
          onSubmit={e => {
            e.preventDefault();
            submitName();
          }}
          novalidate
        >
          <Field
            label={s().nameLabel}
            name="name"
            error={nameInvalid() ? s().nameInvalid : null}
            onInput={() => setNameInvalid(false)}
          />
        </form>
      </Show>
      <Show when={shown().code}>{code => <p class="sync-code">{codeText(code())}</p>}</Show>
    </StepDialog>
  );
}

/** The days that two devices changed before a sync, with the version that lost. */
export function ConflictsDialog(props: { onClose: () => void }) {
  const { i18n, sync, data } = useApp();
  const s = () => i18n.dict().sync;
  const [busy, setBusy] = createSignal(false);
  const versionOf = (day: ObservationInput | null | undefined, missing: string) => {
    if (!day) return missing;
    const code = formatCodeString(day) || s().conflictNoCode;
    return day.notes ? `${code} · ${day.notes}` : code;
  };
  const resolve = async (conflict: SyncConflict, restore: boolean) => {
    setBusy(true);
    await sync.resolveConflict(conflict, restore).finally(() => setBusy(false));
    if (!sync.conflicts().length) props.onClose();
  };
  return (
    <StepDialog
      title={s().conflicts}
      status={s().conflictsNote}
      onClose={() => !busy() && props.onClose()}
      actions={[{ label: s().close, onClick: () => !busy() && props.onClose() }]}
    >
      <ul class="sync-conflicts">
        <For each={sync.conflicts()}>
          {conflict => (
            <li class="sync-conflict">
              <h3>
                {i18n.date(conflict.date, { day: 'numeric', month: 'short', year: 'numeric' })}
              </h3>
              <dl>
                <dt>{s().conflictOther}</dt>
                <dd>
                  {versionOf(
                    conflict.day && { date: conflict.date, ...conflict.day },
                    s().conflictDeleted
                  )}
                </dd>
                <dt>{s().conflictNow}</dt>
                <dd>
                  {versionOf(
                    data.observations().find(o => o.date === conflict.date),
                    s().conflictNone
                  )}
                </dd>
              </dl>
              <div class="confirm-actions">
                <button
                  type="button"
                  class="button-secondary"
                  disabled={busy()}
                  onClick={() => void resolve(conflict, false)}
                >
                  {s().conflictDismiss}
                </button>
                <button
                  type="button"
                  class="button-primary"
                  disabled={busy()}
                  onClick={() => void resolve(conflict, true)}
                >
                  {s().conflictRestore}
                </button>
              </div>
            </li>
          )}
        </For>
      </ul>
    </StepDialog>
  );
}
