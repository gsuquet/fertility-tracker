import { invitePoll, runInvite, runJoin } from '../sync/invitationRun';
import type { InviteHost, JoinDevice } from '../sync/invitationRun';
import type { DeviceRecord, KeyStore } from '../sync/keyStore';
import type { RelayClient } from '../sync/relayClient';
import { createMemoryKeyStore } from './relayHarness';

/** An owner device without a sync, for an invitation. */
export const inviteHost = (relay: RelayClient, keyStore: KeyStore): InviteHost => ({
  withSync: action => action({ relay, keyStore }),
  log: () => undefined,
  syncNow: async () => undefined,
});

/** A new device that can always join. */
export const joinDevice = (relay: RelayClient, keyStore: KeyStore): JoinDevice => ({
  check: async () => undefined,
  enter: async save => {
    await save({ relay, keyStore });
  },
});

/** Adds a new device to the vault of the owner record with the whole invitation. */
export async function joinMember(
  relay: RelayClient,
  ownerStore: KeyStore,
  role: DeviceRecord['role'],
  name = 'Tablet'
) {
  const keyStore = createMemoryKeyStore();
  const pollMs = invitePoll.ms;
  invitePoll.ms = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = (reason: string | null) => reason && reject(new Error(reason));
      const join = (link: string) =>
        runJoin({
          services: async () => ({ relay, keyStore }),
          fragment: link,
          device: joinDevice(relay, keyStore),
          onStep: step => {
            if (step.kind === 'name') step.submit(name);
            if (step.kind === 'confirm') step.accept();
            if (step.kind === 'done') resolve();
            if (step.kind === 'end') fail(step.message);
          },
          onProblem: fail,
        });
      runInvite({
        host: inviteHost(relay, ownerStore),
        role,
        appUrl: '',
        onStep: step => {
          if (step.kind === 'waiting') join(step.link);
          if (step.kind === 'confirm') step.approve();
          if (step.kind === 'end') fail(step.message);
        },
        onProblem: fail,
      });
    });
  } finally {
    invitePoll.ms = pollMs;
  }
  return { record: (await keyStore.load()) as DeviceRecord, keyStore };
}
