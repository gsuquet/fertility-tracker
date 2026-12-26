/** The invitation on the owner device and on the new device. */
import { randomBytes, sha256, toBase64Url, utf8 } from '../domain/vault/bytes';
import {
  checkAnswer,
  checkJoinRequest,
  checkReveal,
  confirmationCode,
  makeJoinRequest,
  makeOffer,
  makeReveal,
  newInvitation,
  signAnswer,
} from '../domain/vault/invitation';
import type {
  Answer,
  AnswerContent,
  Invitation,
  JoinRequest,
  Offer,
  Reveal,
} from '../domain/vault/invitation';
import type { Member } from '../domain/vault/vaultObject';
import { VaultError, memberFor, openSession, ownerKeys, writeSession } from './deviceVault';
import type { DeviceRecord, KeyStore } from './keyStore';
import type { RelayClient } from './relayClient';

export interface OwnerInvitation {
  invitation: Invitation;
  role: Member['role'];
  /** The offer of the owner device. The code uses this offer, not the offer on the relay. */
  offer: Offer;
  /** The first valid join request. The owner device keeps it before it sends its offer. */
  request?: JoinRequest;
  /** The record after the add of the member. The owner device keeps it before it sends its answer. */
  added?: DeviceRecord;
}

interface Messages {
  request?: unknown;
  offer?: unknown;
  reveal?: unknown;
  answer?: unknown;
}

export type OwnerCheck =
  | { status: 'waiting' }
  | { status: 'expired' | 'refused' }
  | { status: 'confirm'; code: string; request: JoinRequest; name: string };

export interface JoinState {
  invitation: Invitation;
  request: JoinRequest;
  nonce: string;
  privateKey: CryptoKey;
  publicKey: string;
  token: string;
  /** The first valid offer. The new device keeps it before it sends its reveal. */
  offer?: Offer;
}

export type JoinCheck =
  | { status: 'waiting' }
  | { status: 'expired' | 'refused' }
  | { status: 'confirm'; code: string; offer: Offer }
  | { status: 'answered'; code: string; offer: Offer; content: AnswerContent };

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isOffer = (value: unknown): value is Offer =>
  isRecord(value) &&
  typeof value.nonce === 'string' &&
  typeof value.vaultId === 'string' &&
  typeof value.signingPublicKey === 'string';

const sameOffer = (value: unknown, offer: Offer) =>
  isOffer(value) &&
  value.nonce === offer.nonce &&
  value.vaultId === offer.vaultId &&
  value.signingPublicKey === offer.signingPublicKey;

const sameRequest = (value: JoinRequest, request: JoinRequest) =>
  value.publicKey === request.publicKey &&
  value.tokenHash === request.tokenHash &&
  value.nonceHash === request.nonceHash &&
  value.name.iv === request.name.iv &&
  value.name.data === request.name.data &&
  value.mac === request.mac;

/** The messages of the invitation, or a status when the relay does not give them. */
async function messagesOf(relay: RelayClient, inviteId: string, token: string) {
  const result = await relay.getInvite(inviteId, token);
  if (!result.ok && result.status === 404) return 'expired' as const;
  if (!result.ok) throw new VaultError('relay', result);
  const messages: unknown = JSON.parse(result.text);
  return (isRecord(messages) ? messages : {}) as Messages;
}

const post = async (
  relay: RelayClient,
  inviteId: string,
  step: 'request' | 'offer' | 'reveal' | 'answer',
  message: unknown,
  token?: string
) => {
  const result = await relay.postInvite(inviteId, step, message, token);
  if (!result.ok) throw new VaultError('relay', result);
};

/** Makes an invitation on the relay, and the offer with the current signing key. Only an owner can invite. */
export async function startInvitation(
  relay: RelayClient,
  keyStore: KeyStore,
  record: DeviceRecord,
  role: Member['role']
): Promise<OwnerInvitation> {
  const session = await openSession(relay, keyStore, record);
  await ownerKeys(session);
  const invitation = newInvitation();
  const result = await relay.putInvite(invitation.id, record.token, record.vaultId);
  if (!result.ok) throw new VaultError('relay', result);
  const offer = makeOffer(record.vaultId, session.record.trustedSigningKey);
  return { invitation, role, offer };
}

/**
 * One check of the invitation by the owner device. It sends its own offer when the request is
 * valid, and gives the code from its own offer only.
 */
export async function checkAsOwner(
  relay: RelayClient,
  record: DeviceRecord,
  owner: OwnerInvitation
): Promise<OwnerCheck> {
  const { invitation, offer } = owner;
  const messages = await messagesOf(relay, invitation.id, record.token);
  if (messages === 'expired') return { status: 'expired' };
  if (messages.request === undefined) return { status: 'waiting' };
  const refuse = async (): Promise<OwnerCheck> => {
    await relay.deleteInvite(invitation.id, record.token);
    return { status: 'refused' };
  };
  const name = await checkJoinRequest(invitation, messages.request);
  if (name === null) return refuse();
  const request = messages.request as JoinRequest;
  // A relay that changes the request after the offer could try many requests to get the same code
  if (owner.request && !sameRequest(request, owner.request)) return refuse();
  if (messages.offer === undefined) {
    owner.request = request;
    await post(relay, invitation.id, 'offer', offer, record.token);
    return { status: 'waiting' };
  }
  if (!owner.request || !sameOffer(messages.offer, offer)) return refuse();
  if (messages.reveal === undefined) return { status: 'waiting' };
  if (!(await checkReveal(request, messages.reveal))) return refuse();
  const code = await confirmationCode(invitation, request, offer, messages.reveal as Reveal);
  return { status: 'confirm', code, request, name };
}

/**
 * After the user confirmed the codes: checks the messages again, adds the member to the vault,
 * then sends the signed answer. A second call after a failed answer keeps the same member.
 */
export async function approveInvitation(
  relay: RelayClient,
  keyStore: KeyStore,
  record: DeviceRecord,
  owner: OwnerInvitation
): Promise<DeviceRecord> {
  const check = await checkAsOwner(relay, record, owner);
  // The response of the answer was lost, and the new device used the invitation meanwhile
  if (check.status === 'expired' && owner.added) return owner.added;
  if (check.status !== 'confirm') throw new VaultError('invitation', { error: check.status });
  const { request, name } = check;
  const session = await openSession(relay, keyStore, record);
  const keys = await ownerKeys(session);
  const existing = session.header.keyring.find(member => member.publicKey === request.publicKey);
  if (existing && (existing.role !== owner.role || existing.tokenHash !== request.tokenHash))
    throw new VaultError('invitation', { error: 'member' });
  let memberId = existing?.id;
  let written = session;
  if (!memberId) {
    memberId = toBase64Url(randomBytes(8));
    const member = await memberFor(session, keys, {
      id: memberId,
      role: owner.role,
      publicKey: request.publicKey,
      tokenHash: request.tokenHash,
      name,
    });
    const next = await writeSession(relay, keyStore, session, {
      keyring: [...session.header.keyring, member],
    });
    if (!next) throw new VaultError('relay', { status: 412, error: 'changed' });
    written = next;
  }
  const answer: Answer = await signAnswer(
    {
      vaultId: record.vaultId,
      inviteId: owner.invitation.id,
      memberId,
      role: owner.role,
      publicKey: request.publicKey,
      counter: written.header.counter,
    },
    keys.signingKey
  );
  const triedBefore = owner.added !== undefined;
  owner.added = written.record;
  const result = await relay.postInvite(owner.invitation.id, 'answer', answer, record.token);
  // 409: the relay has the answer of an earlier call, whose response was lost
  const sentBefore = existing !== undefined && result.status === 409;
  // 404: the new device used that answer after the check above, and deleted the invitation
  const usedBefore = triedBefore && result.status === 404;
  if (!result.ok && !sentBefore && !usedBefore) throw new VaultError('relay', result);
  return written.record;
}

/** The new device makes its keys and its token, and sends the join request with its name. */
export async function startJoin(
  relay: RelayClient,
  invitation: Invitation,
  name: string
): Promise<JoinState> {
  const pair = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
  const publicKey = toBase64Url(
    new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  );
  const token = toBase64Url(randomBytes(32));
  const tokenHash = toBase64Url(await sha256(utf8(token)));
  const { request, nonce } = await makeJoinRequest(invitation, publicKey, tokenHash, name);
  await post(relay, invitation.id, 'request', request);
  return { invitation, request, nonce, privateKey: pair.privateKey, publicKey, token };
}

/** One check of the invitation by the new device. It sends the reveal after the offer. */
export async function checkAsNewDevice(relay: RelayClient, join: JoinState): Promise<JoinCheck> {
  const { invitation, request, token } = join;
  const messages = await messagesOf(relay, invitation.id, token);
  if (messages === 'expired') return { status: 'expired' };
  if (messages.offer === undefined) return { status: 'waiting' };
  // A relay that changes the offer after the reveal could try many offers to get the same code
  if (!isOffer(messages.offer) || (join.offer && !sameOffer(messages.offer, join.offer)))
    return { status: 'refused' };
  join.offer ??= messages.offer;
  const { offer } = join;
  const reveal = makeReveal(join.nonce);
  if (messages.reveal === undefined) await post(relay, invitation.id, 'reveal', reveal, token);
  const code = await confirmationCode(invitation, request, offer, reveal);
  if (messages.answer === undefined) return { status: 'confirm', code, offer };
  const content = await checkAnswer(messages.answer, invitation, request, offer);
  return content ? { status: 'answered', code, offer, content } : { status: 'refused' };
}

/** After the user confirmed the codes: reads the vault with the new keys and saves the device record. */
export async function finishJoin(
  relay: RelayClient,
  keyStore: KeyStore,
  join: JoinState,
  offer: Offer,
  content: AnswerContent
): Promise<DeviceRecord> {
  const record: DeviceRecord = {
    vaultId: content.vaultId,
    memberId: content.memberId,
    role: content.role,
    token: join.token,
    privateKey: join.privateKey,
    publicKey: join.publicKey,
    trustedSigningKey: offer.signingPublicKey,
    last: { counter: content.counter },
  };
  const session = await openSession(relay, keyStore, record);
  await relay.deleteInvite(join.invitation.id, join.token);
  return session.record;
}
