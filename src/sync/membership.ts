/** Removal of a member, a new recovery code and a recovery with the code. */
import { randomBytes, sha256, toBase64Url, utf8 } from '../domain/vault/bytes';
import { lookupCopyOf, newRecoveryMember, readRecoveryCode } from '../domain/vault/recoveryMember';
import { readVaultObject } from '../domain/vault/vaultObject';
import {
  VaultError,
  memberFor,
  memberNames,
  openSession,
  ownerKeys,
  writeRekeyed,
  writeSession,
} from './deviceVault';
import type { MemberName, OwnerKeys, RecordSaver, VaultSession } from './deviceVault';
import type { DeviceRecord, KeyStore } from './keyStore';
import type { RelayClient } from './relayClient';
import { isOutOfVault } from '../utils/syncFailure';

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const newId = (bytes: number) => toBase64Url(randomBytes(bytes));
const hashOf = async (text: string) => toBase64Url(await sha256(utf8(text)));
const rawPublicKey = async (key: CryptoKey) =>
  toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
const changed = () => new VaultError('relay', { status: 412, error: 'changed' });

/** A record saver in memory, for the record of the recovery member, which the device never saves. */
const memorySaver = (): RecordSaver => ({ save: async () => {} });

/** The member to remove. Not this device, and not the recovery member: a new code replaces it. */
function targetOf(session: VaultSession, keys: OwnerKeys, memberId: string) {
  const target = session.header.keyring.find(member => member.id === memberId);
  const recoveryId = lookupCopyOf(keys.lookupCopy)?.memberId;
  if (!target || memberId === session.record.memberId || memberId === recoveryId)
    throw new VaultError('member');
  return target;
}

/** Removes a member with a rekey. A removed owner also gets a new signing key in the chain. */
export async function removeMember(
  relay: RelayClient,
  keyStore: KeyStore,
  record: DeviceRecord,
  memberId: string
): Promise<DeviceRecord> {
  const session = await openSession(relay, keyStore, record);
  const keys = await ownerKeys(session);
  const target = targetOf(session, keys, memberId);
  const written = await writeRekeyed(relay, keyStore, session, keys, {
    remove: [memberId],
    rotateSigning: target.role === 'owner',
  });
  if (!written) throw changed();
  return written.record;
}

/**
 * Removes a member. After an owner device, it makes a new recovery code, because that device can
 * know the old one. The code is null for a reader.
 */
export async function removeDevice(
  relay: RelayClient,
  keyStore: KeyStore,
  record: DeviceRecord,
  memberId: string
): Promise<{ record: DeviceRecord; recoveryCode: string | null }> {
  const session = await openSession(relay, keyStore, record);
  const keys = await ownerKeys(session);
  const target = targetOf(session, keys, memberId);
  if (target.role !== 'owner') {
    const next = await removeMember(relay, keyStore, session.record, memberId);
    return { record: next, recoveryCode: null };
  }
  // One rekey removes the device and the old code: a failure leaves both in the vault
  return replaceRecovery(relay, keyStore, session, keys, [memberId]);
}

export interface DeviceEntry extends MemberName {
  kind: 'this' | 'recovery' | 'other';
}

/** The members of the vault, with their names, for the device list of an owner device. */
export async function listMembers(
  relay: RelayClient,
  keyStore: KeyStore,
  record: DeviceRecord
): Promise<DeviceEntry[]> {
  const session = await openSession(relay, keyStore, record);
  const keys = await ownerKeys(session);
  const recoveryId = lookupCopyOf(keys.lookupCopy)?.memberId;
  return (await memberNames(session)).map(member => ({
    ...member,
    kind: member.id === record.memberId ? 'this' : member.id === recoveryId ? 'recovery' : 'other',
  }));
}

/** Removes this device from the vault with a rekey, then deletes its record. The days stay. */
export async function leaveVault(
  relay: RelayClient,
  keyStore: KeyStore,
  record: DeviceRecord
): Promise<void> {
  let session: Awaited<ReturnType<typeof openSession>>;
  try {
    session = await openSession(relay, keyStore, record);
  } catch (error) {
    if (!isOutOfVault(error)) throw error;
    await keyStore.clear();
    return;
  }
  const keys = await ownerKeys(session);
  // The record of the rekey is of a removed member: the device does not save it
  const written = await writeRekeyed(relay, memorySaver(), session, keys, {
    remove: [record.memberId],
    rotateSigning: true,
  });
  if (!written) throw changed();
  await keyStore.clear();
}

/**
 * Deletes the shared chart from the relay: the recovery object, the vault and its history
 * copies. Each device of the vault then stops syncing, and keeps the days that it shows.
 */
export async function deleteSharedVault(
  relay: RelayClient,
  keyStore: KeyStore,
  record: DeviceRecord
): Promise<void> {
  const session = await openSession(relay, keyStore, record);
  const lookup = lookupCopyOf((await ownerKeys(session)).lookupCopy);
  if (lookup) {
    const removed = await relay.deleteRecovery(lookup.lookupId, record.token);
    // A recovery object that is already gone is not an error
    if (!removed.ok && removed.status !== 404) throw new VaultError('relay', removed);
  }
  const deleted = await relay.deleteVault(record.vaultId, record.token);
  if (!deleted.ok) throw new VaultError('relay', deleted);
  await keyStore.clear();
}

/** Replaces the recovery member and the lookup object. Gives the new code. */
export async function newRecoveryCode(
  relay: RelayClient,
  keyStore: KeyStore,
  record: DeviceRecord
): Promise<{ record: DeviceRecord; recoveryCode: string }> {
  const session = await openSession(relay, keyStore, record);
  return replaceRecovery(relay, keyStore, session, await ownerKeys(session), []);
}

/** Replaces the recovery member, and removes the other members in the same rekey. */
async function replaceRecovery(
  relay: RelayClient,
  keyStore: KeyStore,
  session: VaultSession,
  keys: OwnerKeys,
  remove: string[]
): Promise<{ record: DeviceRecord; recoveryCode: string }> {
  const { record } = session;
  const old = lookupCopyOf(keys.lookupCopy);
  if (!old) throw new VaultError('keys');
  const recovery = await newRecoveryMember(record.vaultId);
  const created = await relay.putRecovery(
    recovery.lookupId,
    record.token,
    record.vaultId,
    recovery.lookupObject,
    null
  );
  if (!created.ok) throw new VaultError('relay', created);
  const written = await writeRekeyed(relay, keyStore, session, keys, {
    remove: [old.memberId, ...remove],
    rotateSigning: true,
    recovery,
  });
  if (!written) throw changed();
  await relay.deleteRecovery(old.lookupId, record.token);
  return { record: written.record, recoveryCode: recovery.code };
}

/** Adds this device to the vault with the recovery code and its name, then makes a new code. */
export async function recoverWithCode(
  relay: RelayClient,
  keyStore: KeyStore,
  code: string,
  name: string
): Promise<{ record: DeviceRecord; recoveryCode: string }> {
  const recovery = await readRecoveryCode(code);
  if (!recovery) throw new VaultError('code');
  const lookup = await relay.getRecovery(recovery.lookupId);
  if (!lookup.ok) throw new VaultError('relay', lookup);
  const found = await recovery.openLookup(lookup.text);
  if (!found) throw new VaultError('code');
  const { vaultId } = found;

  const vault = await relay.getVault(vaultId, recovery.accessToken);
  if (!vault.ok) throw new VaultError('relay', vault);
  const read = readVaultObject(vault.text);
  const opened = read ? await found.openMember(read.header) : 'removed';
  if (typeof opened === 'string') throw new VaultError(opened);

  const temporary = memorySaver();
  const session = await openSession(relay, temporary, {
    vaultId,
    memberId: opened.memberId,
    role: 'owner',
    token: recovery.accessToken,
    privateKey: opened.privateKey,
    publicKey: opened.publicKey,
    trustedSigningKey: opened.signingPublicKey,
    last: { counter: opened.counter },
  });
  const keys = await ownerKeys(session);
  const device = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
  const token = newId(32);
  const memberId = newId(8);
  const publicKey = await rawPublicKey(device.publicKey);
  // The recovery member has no lookup copy. The device gets one, so that it can make a new code
  // later when the new code below fails.
  const member = await memberFor(
    session,
    { ...keys, lookupCopy: opened.lookupCopy },
    {
      id: memberId,
      role: 'owner',
      publicKey,
      tokenHash: await hashOf(token),
      name,
    }
  );
  const written = await writeSession(relay, temporary, session, {
    keyring: [...session.header.keyring, member],
  });
  if (!written) throw changed();
  const record: DeviceRecord = {
    vaultId,
    memberId,
    role: 'owner',
    token,
    privateKey: device.privateKey,
    publicKey,
    trustedSigningKey: written.record.trustedSigningKey,
    last: written.record.last,
  };
  await keyStore.save(record);
  // The lookup copy in the vault, not the values of the code: another owner can make a new code first
  return newRecoveryCode(relay, keyStore, record);
}
