import { For, Show, createSignal, onSettled } from 'solid-js';
import { isUserObservation } from '../../domain/backupReminder';
import { formatCodeString } from '../../domain/codeParser';
import { cleanDeviceName } from '../../domain/vault/deviceName';
import type { SyncConflict } from '../../domain/sync/merge';
import { JoinStop, runInvite, runJoin } from '../../sync/invitationRun';
import type { InvitationRun, InviteStep, JoinRules, JoinStep } from '../../sync/invitationRun';
import type { DeviceRecord } from '../../sync/keyStore';
import type { ObservationInput } from '../../types/crms';
import { signInAgain } from '../../utils/signIn';
import type { SyncFailure } from '../../utils/syncFailure';
import { useApp } from '../app/context';
import type { CycleData } from '../state/cycleData';
import { Field, QrCode, StepDialog, codeText, useCopy } from './parts';
import type { StepAction } from './parts';

const appUrl = () => `${window.location.origin}${window.location.pathname}`;

/** Removes the demo days before the device joins a chart. Throws when the browser refuses. */
export function removeDemoDays(data: Pick<CycleData, 'observations' | 'applySyncedObservations'>) {
  const list = data.observations();
  const kept = list.filter(isUserObservation);
  if (kept.length === list.length) return;
  if (!data.applySyncedObservations(kept, false)) throw new Error('The browser refused the write');
}

/** Invites a device of the user, or a partner who only reads the chart. */
export function InviteDialog(props: { invited: DeviceRecord['role']; onClose: () => void }) {
  const { i18n, sync } = useApp();
  const s = () => i18n.dict().sync;
  const [step, setStep] = createSignal<InviteStep>({ kind: 'start' });
  const [problem, setProblem] = createSignal<SyncFailure | null>(null);
  const { copied, copy } = useCopy();
  let run!: InvitationRun;
  onSettled(() => {
    run = runInvite({
      host: sync,
      role: props.invited,
      appUrl: appUrl(),
      onStep: setStep,
      onProblem: setProblem,
    });
    return run.stop;
  });
  const cancel = () => {
    run.stop();
    props.onClose();
  };

  const title = () => (props.invited === 'owner' ? s().inviteTitle : s().invitePartner);
  const close = (): StepAction => ({
    label: s().close,
    onClick: () => props.onClose(),
    primary: true,
  });
  // After an expired sign-in, only this button opens the sign-in page
  const reload = (): StepAction => ({ label: s().reload, onClick: () => signInAgain() });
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
            // The add can continue after a sign-in in another tab: the codes stay
            ...(problem() === 'signIn' ? [reload()] : []),
            { label: s().codesMatch, onClick: now.approve, primary: true },
          ],
        };
      case 'done':
        return {
          status: props.invited === 'owner' ? s().inviteDone : s().invitePartnerDone,
          actions: [close()],
        };
      default:
        return {
          status: title(),
          alert: s()[now.message],
          actions:
            now.message === 'signIn'
              ? [
                  { ...close(), primary: false },
                  { ...reload(), primary: true },
                ]
              : [close()],
        };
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

/** Joins the chart of an invitation link: `#invite=<id>.<secret>`. */
export function JoinDialog(props: { fragment: string; onClose: () => void }) {
  const { i18n, sync, data } = useApp();
  const s = () => i18n.dict().sync;
  const [step, setStep] = createSignal<JoinStep>({ kind: 'checking' });
  const [problem, setProblem] = createSignal<SyncFailure | null>(null);
  const [nameInvalid, setNameInvalid] = createSignal(false);
  let run!: InvitationRun;
  const formId = `join-${Math.random().toString(36).slice(2)}`;

  const rules: JoinRules = {
    check: async keyStore => {
      if (await keyStore.load()) throw new JoinStop('alreadySynced');
      // No join while an undo copy exists: the copy could bring back days that the chart lost
      if (data.undoChange() !== null) throw new JoinStop('undoFirst');
    },
    prepare: () => removeDemoDays(data),
  };
  onSettled(() => {
    run = runJoin({
      host: sync,
      fragment: props.fragment,
      rules,
      onStep: setStep,
      onProblem: setProblem,
    });
    return run.stop;
  });
  const cancel = () => {
    run.stop();
    props.onClose();
  };
  const submitName = () => {
    const form = document.getElementById(formId) as HTMLFormElement;
    const name = cleanDeviceName((form.elements.namedItem('name') as HTMLInputElement).value);
    if (name === null) {
      setNameInvalid(true);
      return;
    }
    // The form shows only in this step
    (step() as Extract<JoinStep, { kind: 'name' }>).submit(name);
  };

  const close = (): StepAction => ({
    label: s().close,
    onClick: () => props.onClose(),
    primary: true,
  });
  // The join starts again with the same link after the sign-in
  const reload = (): StepAction => ({
    label: s().reload,
    onClick: () => signInAgain(props.fragment),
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
            { label: s().codesMatch, onClick: now.accept, primary: true },
          ],
        };
      case 'joining':
        return { status: s().working, actions: now.finishing ? [] : [cancelAction()] };
      case 'done':
        return { status: s().joinDone, actions: [close()] };
      default:
        return {
          status: s().joinTitle,
          alert: s()[now.message],
          actions:
            now.message === 'signIn'
              ? [
                  { ...close(), primary: false },
                  { ...reload(), primary: true },
                ]
              : [close()],
        };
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
