import { describe, expect, it } from 'vitest';
import { randomBytes, sha256, toBase64Url, utf8 } from '../../domain/vault/bytes';
import {
  earlierKeyContext,
  lookupObjectContext,
  recoveryBlobContext,
  unwrapWithKey,
  wrapWithKey,
} from '../../domain/vault/keyWrap';
import {
  deriveRecoveryValues,
  formatRecoveryCode,
  newRecoverySecret,
  parseRecoveryCode,
} from '../../domain/vault/recoveryCode';
import { readVaultObject } from '../../domain/vault/vaultObject';
import type { VaultHeader } from '../../domain/vault/vaultObject';
import { createMemoryKeyStore, createRelayHarness } from '../../test/relayHarness';
import {
  VaultError,
  createVault,
  lookupCopyOf,
  memberNames,
  openSession,
  vaultStoreOf,
  writeSession,
} from '../deviceVault';
import {
  approveInvitation,
  checkAsNewDevice,
  checkAsOwner,
  finishJoin,
  startInvitation,
  startJoin,
} from '../invitationFlow';
import type { DeviceRecord, KeyStore } from '../keyStore';
import {
  deleteSharedVault,
  leaveVault,
  listMembers,
  newRecoveryCode,
  recoverWithCode,
  removeDevice,
  removeMember,
} from '../membership';
import type { RelayClient } from '../relayClient';

const days = [
  { date: '2026-10-01', day: { bleeding: 'H' }, clock: { time: 5, counter: 0, member: 'm' } },
] as never;

const reasonOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof VaultError) return { reason: error.reason, ...error.detail };
    throw error;
  }
  throw new Error('No error');
};

const join = async (relay: RelayClient, ownerStore: KeyStore, role: 'owner' | 'reader') => {
  const ownerRecord = (await ownerStore.load()) as DeviceRecord;
  const owner = await startInvitation(relay, ownerStore, ownerRecord, role);
  const state = await startJoin(relay, owner.invitation, 'Tablet');
  await checkAsOwner(relay, ownerRecord, owner);
  await checkAsNewDevice(relay, state);
  await checkAsOwner(relay, ownerRecord, owner);
  await approveInvitation(relay, ownerStore, ownerRecord, owner);
  const answered = await checkAsNewDevice(relay, state);
  if (answered.status !== 'answered') throw new Error(answered.status);
  const store = createMemoryKeyStore();
  const record = await finishJoin(relay, store, state, answered.offer, answered.content);
  return { record, store };
};

const setup = async () => {
  const harness = createRelayHarness();
  const ownerStore = createMemoryKeyStore();
  const { record, recoveryCode } = await createVault(harness.relay, ownerStore, 'Phone');
  const store = vaultStoreOf(harness.relay, ownerStore, record);
  const first = await store.read();
  await store.write(days, first?.etag ?? null);
  const headerOf = () =>
    (
      readVaultObject(harness.objects.get(`vaults/${record.vaultId}`)?.value as string) as {
        header: VaultHeader;
      }
    ).header;
  const owner = async () => (await ownerStore.load()) as DeviceRecord;
  return { ...harness, ownerStore, recoveryCode, headerOf, owner };
};

const daysOf = async (relay: RelayClient, store: KeyStore) =>
  (await openSession(relay, store, (await store.load()) as DeviceRecord)).days;

describe('removal of a member', () => {
  it('removes a reader with a new data key, and keeps the old key in the earlier keys', async () => {
    const { relay, ownerStore, headerOf, owner } = await setup();
    const reader = await join(relay, ownerStore, 'reader');
    const before = await openSession(relay, ownerStore, await owner());
    const chain = before.header.signingChain.length;
    await removeMember(relay, ownerStore, await owner(), reader.record.memberId);
    const header = headerOf();
    expect(header.keyring.some(m => m.id === reader.record.memberId)).toBe(false);
    expect(header.keyId).not.toBe(before.header.keyId);
    expect(header.signingChain).toHaveLength(chain);
    expect(await daysOf(relay, ownerStore)).toEqual(days);
    expect(await reasonOf(daysOf(relay, reader.store))).toMatchObject({
      reason: 'relay',
      status: 401,
    });
    // The earlier key decrypts with the new data key
    const after = await openSession(relay, ownerStore, await owner());
    const earlier = after.header.earlierKeys[0];
    const raw = await unwrapWithKey(
      earlier?.key as never,
      after.dataKey,
      earlierKeyContext(after.record.vaultId, before.header.keyId)
    );
    expect(raw).toEqual(before.rawDataKey);
  });

  it('encrypts the names again with the new data key, and drops a name that does not decrypt', async () => {
    const { relay, ownerStore, headerOf, owner } = await setup();
    const tablet = await join(relay, ownerStore, 'owner');
    const reader = await join(relay, ownerStore, 'reader');
    // The entry of the tablet gets a name of another key
    const session = await openSession(relay, ownerStore, await owner());
    const otherKey = await crypto.subtle.importKey('raw', randomBytes(32), 'AES-GCM', false, [
      'encrypt',
    ]);
    const keyring = await Promise.all(
      session.header.keyring.map(async member =>
        member.id === tablet.record.memberId
          ? {
              ...member,
              name: await wrapWithKey(utf8('Lost'), otherKey, {
                vaultId: session.record.vaultId,
                memberId: member.id,
                keyId: session.header.keyId,
                purpose: 'name',
              }),
            }
          : member
      )
    );
    await writeSession(relay, ownerStore, session, { keyring });
    await removeMember(relay, ownerStore, await owner(), reader.record.memberId);
    const after = await openSession(relay, ownerStore, await owner());
    expect(after.header.keyId).not.toBe(session.header.keyId);
    expect(await memberNames(after)).toEqual([
      { id: (await owner()).memberId, role: 'owner', name: 'Phone' },
      { id: expect.any(String), role: 'owner', name: null },
      { id: tablet.record.memberId, role: 'owner', name: null },
    ]);
    expect(headerOf().keyring.find(m => m.id === tablet.record.memberId)?.name).toBeUndefined();
  });

  it('encrypts each earlier key again at the next rekey', async () => {
    const { relay, ownerStore, owner } = await setup();
    const first = await join(relay, ownerStore, 'reader');
    const second = await join(relay, ownerStore, 'reader');
    const start = await openSession(relay, ownerStore, await owner());
    await removeMember(relay, ownerStore, await owner(), first.record.memberId);
    await removeMember(relay, ownerStore, await owner(), second.record.memberId);
    const end = await openSession(relay, ownerStore, await owner());
    expect(end.header.earlierKeys).toHaveLength(2);
    const [oldest] = end.header.earlierKeys;
    const raw = await unwrapWithKey(
      oldest?.key as never,
      end.dataKey,
      earlierKeyContext(end.record.vaultId, start.header.keyId)
    );
    expect(raw).toEqual(start.rawDataKey);
  });

  it('lists the members with their names and kinds, on an owner device only', async () => {
    const { relay, ownerStore, owner, headerOf } = await setup();
    const tablet = await join(relay, ownerStore, 'owner');
    const reader = await join(relay, ownerStore, 'reader');
    const recoveryId = headerOf().keyring[1]?.id;
    expect(await listMembers(relay, ownerStore, await owner())).toEqual([
      { id: (await owner()).memberId, role: 'owner', name: 'Phone', kind: 'this' },
      { id: recoveryId, role: 'owner', name: null, kind: 'recovery' },
      { id: tablet.record.memberId, role: 'owner', name: 'Tablet', kind: 'other' },
      { id: reader.record.memberId, role: 'reader', name: 'Tablet', kind: 'other' },
    ]);
    // On the tablet, the tablet is this device
    const onTablet = await listMembers(relay, tablet.store, tablet.record);
    expect(onTablet.find(m => m.kind === 'this')?.id).toBe(tablet.record.memberId);
    expect(onTablet.find(m => m.kind === 'recovery')?.id).toBe(recoveryId);
    expect(await reasonOf(listMembers(relay, reader.store, reader.record))).toEqual({
      reason: 'reader',
    });
    // The recovery member goes only with a new recovery code
    expect(
      await reasonOf(removeMember(relay, ownerStore, await owner(), recoveryId as string))
    ).toEqual({ reason: 'member' });
  });

  it('removes a reader without a new code, and an owner device with a new code', async () => {
    const { relay, ownerStore, owner, recoveryCode, failWhen, headerOf } = await setup();
    const reader = await join(relay, ownerStore, 'reader');
    const tablet = await join(relay, ownerStore, 'owner');
    const first = await removeDevice(relay, ownerStore, await owner(), reader.record.memberId);
    expect(first.recoveryCode).toBeNull();
    expect(first.record).toEqual(await owner());
    // A failure of the new code leaves the device and the old code in the vault
    failWhen(request => request.url.includes('/recovery/'));
    expect(
      await reasonOf(removeDevice(relay, ownerStore, await owner(), tablet.record.memberId))
    ).toMatchObject({ reason: 'relay' });
    failWhen(null);
    expect((await listMembers(relay, ownerStore, await owner())).map(m => m.name)).toEqual([
      'Phone',
      null,
      'Tablet',
    ]);
    const oldRecoveryId = headerOf().keyring[1]?.id;
    const second = await removeDevice(relay, ownerStore, await owner(), tablet.record.memberId);
    expect(second.recoveryCode).toEqual(expect.any(String));
    // One rekey removed the device and the old recovery member
    expect(headerOf().keyring.some(m => m.id === oldRecoveryId)).toBe(false);
    expect(headerOf().keyring.some(m => m.id === tablet.record.memberId)).toBe(false);
    expect(await reasonOf(daysOf(relay, tablet.store))).toMatchObject({
      reason: 'relay',
      status: 401,
    });
    expect(second.record).toEqual(await owner());
    const names = (await listMembers(relay, ownerStore, await owner())).map(m => m.name);
    expect(names).toEqual(['Phone', null]);
    // The old code stops working, and the new one works
    expect(
      await reasonOf(recoverWithCode(relay, createMemoryKeyStore(), recoveryCode, 'Laptop'))
    ).toMatchObject({ reason: 'relay', status: 404 });
    expect(
      (
        await recoverWithCode(
          relay,
          createMemoryKeyStore(),
          second.recoveryCode as string,
          'Laptop'
        )
      ).record.vaultId
    ).toBe((await owner()).vaultId);
    // A member that is not in the keyring
    expect(await reasonOf(removeDevice(relay, ownerStore, await owner(), 'nobody'))).toEqual({
      reason: 'member',
    });
  });

  it('removes an owner device with a new signing key, and the other owners follow the chain', async () => {
    const { relay, ownerStore, headerOf, owner } = await setup();
    const removed = await join(relay, ownerStore, 'owner');
    const other = await join(relay, ownerStore, 'owner');
    const chain = headerOf().signingChain.length;
    const next = await removeMember(relay, ownerStore, await owner(), removed.record.memberId);
    expect(headerOf().signingChain).toHaveLength(chain + 1);
    expect(next.trustedSigningKey).toBe(headerOf().signingChain[chain]?.publicKey);
    expect(await daysOf(relay, other.store)).toEqual(days);
    expect((await other.store.load())?.trustedSigningKey).toBe(next.trustedSigningKey);
    expect(await reasonOf(daysOf(relay, removed.store))).toMatchObject({
      reason: 'relay',
      status: 401,
    });
  });

  it('refuses an unknown member, the device itself, and a vault that changed', async () => {
    const { relay, ownerStore, owner, bucket } = await setup();
    expect(await reasonOf(removeMember(relay, ownerStore, await owner(), 'unknown'))).toEqual({
      reason: 'member',
    });
    expect(
      await reasonOf(removeMember(relay, ownerStore, await owner(), (await owner()).memberId))
    ).toEqual({ reason: 'member' });
    const reader = await join(relay, ownerStore, 'reader');
    const put = bucket.put.bind(bucket);
    bucket.put = async (key, value, options) => {
      if (key.startsWith('vaults/')) await put(key, value);
      return put(key, value, options);
    };
    expect(
      await reasonOf(removeMember(relay, ownerStore, await owner(), reader.record.memberId))
    ).toEqual({ reason: 'relay', status: 412, error: 'changed' });
  });

  it('gives a keys error when an earlier key does not decrypt', async () => {
    const { relay, ownerStore, owner } = await setup();
    const reader = await join(relay, ownerStore, 'reader');
    const session = await openSession(relay, ownerStore, await owner());
    const garbage = {
      keyId: 'AA',
      key: { iv: toBase64Url(randomBytes(12)), data: toBase64Url(randomBytes(48)) },
    };
    await writeSession(
      relay,
      ownerStore,
      { ...session, header: { ...session.header, earlierKeys: [garbage] } },
      {}
    );
    expect(
      await reasonOf(removeMember(relay, ownerStore, await owner(), reader.record.memberId))
    ).toEqual({ reason: 'keys' });
  });
  it('keeps a vault without a recovery blob without one, and gives a relay error when the write fails', async () => {
    const { relay, ownerStore, owner, headerOf, failWhen } = await setup();
    const first = await join(relay, ownerStore, 'reader');
    const second = await join(relay, ownerStore, 'reader');
    const session = await openSession(relay, ownerStore, await owner());
    const { recoveryBlob: _blob, ...header } = session.header;
    await writeSession(relay, ownerStore, { ...session, header }, {});
    await removeMember(relay, ownerStore, await owner(), first.record.memberId);
    expect(headerOf().recoveryBlob).toBeUndefined();
    failWhen(request => request.method === 'PUT' && request.url.includes('/vaults/'));
    expect(
      await reasonOf(removeMember(relay, ownerStore, await owner(), second.record.memberId))
    ).toMatchObject({ reason: 'relay', status: 0 });
  });
});

describe('deleteSharedVault', () => {
  it('deletes the vault, its recovery object and its history, and stops each device', async () => {
    const { relay, ownerStore, owner, objects } = await setup();
    const reader = await join(relay, ownerStore, 'reader');
    const record = await owner();
    objects.set(`history/${record.vaultId}/2026-11-01`, {
      value: 'x',
      etag: 'h',
      customMetadata: {},
    });
    await deleteSharedVault(relay, ownerStore, record);
    expect([...objects.keys()].filter(key => !key.startsWith('invites/'))).toEqual([]);
    expect(await ownerStore.load()).toBeNull();
    expect(await reasonOf(daysOf(relay, reader.store))).toMatchObject({
      reason: 'relay',
      status: 404,
    });
  });

  it('goes on when the recovery object is gone, and refuses a reader', async () => {
    const { relay, ownerStore, owner, objects } = await setup();
    const reader = await join(relay, ownerStore, 'reader');
    expect(await reasonOf(deleteSharedVault(relay, reader.store, reader.record))).toEqual({
      reason: 'reader',
    });
    for (const key of objects.keys()) if (key.startsWith('recovery/')) objects.delete(key);
    await deleteSharedVault(relay, ownerStore, await owner());
    expect([...objects.keys()].some(key => key.startsWith('vaults/'))).toBe(false);
  });

  it('deletes a vault whose owner has no lookup copy', async () => {
    const { relay, ownerStore, owner, objects } = await setup();
    const session = await openSession(relay, ownerStore, await owner());
    const keyring = session.header.keyring.map(({ lookup: _lookup, ...m }) => m);
    await writeSession(relay, ownerStore, session, { keyring });
    await deleteSharedVault(relay, ownerStore, await owner());
    expect([...objects.keys()].some(key => key.startsWith('vaults/'))).toBe(false);
    // The relay keeps the recovery object, which no device can reach without the code
    expect([...objects.keys()].some(key => key.startsWith('recovery/'))).toBe(true);
  });

  it('stops on a refused recovery delete, and on a refused vault delete', async () => {
    const { relay, ownerStore, owner } = await setup();
    const record = await owner();
    const refuse = (status: number) => async () => ({ ok: false as const, status, error: 'x' });
    const noRecovery = { ...relay, deleteRecovery: refuse(503) };
    expect(await reasonOf(deleteSharedVault(noRecovery, ownerStore, record))).toMatchObject({
      reason: 'relay',
      status: 503,
    });
    const noVault = { ...relay, deleteVault: refuse(503) };
    expect(await reasonOf(deleteSharedVault(noVault, ownerStore, record))).toMatchObject({
      reason: 'relay',
      status: 503,
    });
    expect(await ownerStore.load()).not.toBeNull();
  });
});

describe('leaveVault', () => {
  it('removes the device with a new signing key, deletes its record, and keeps the days', async () => {
    const { relay, ownerStore, headerOf } = await setup();
    const leaving = await join(relay, ownerStore, 'owner');
    const chain = headerOf().signingChain.length;
    const saves = leaving.store.saves;
    await leaveVault(relay, leaving.store, leaving.record);
    expect(headerOf().keyring.some(m => m.id === leaving.record.memberId)).toBe(false);
    expect(headerOf().signingChain).toHaveLength(chain + 1);
    expect(await leaving.store.load()).toBeNull();
    // Only the read of the vault saves the record, not the rekey
    expect(leaving.store.saves).toBe(saves + 1);
    expect(await daysOf(relay, ownerStore)).toEqual(days);
    expect(await reasonOf(daysOf(relay, createMemoryKeyStore(leaving.record)))).toMatchObject({
      reason: 'relay',
      status: 401,
    });
  });

  it('only deletes the record of a device that is already out of the vault', async () => {
    const { relay, ownerStore, owner, objects } = await setup();
    const removed = await join(relay, ownerStore, 'owner');
    await removeMember(relay, ownerStore, await owner(), removed.record.memberId);
    await leaveVault(relay, removed.store, removed.record);
    expect(await removed.store.load()).toBeNull();
    // A member that the vault does not list, with a token that the relay still accepts
    const other = await join(relay, ownerStore, 'owner');
    await leaveVault(relay, other.store, { ...other.record, memberId: 'gone' });
    expect(await other.store.load()).toBeNull();
    // A vault that the lifecycle rule deleted
    const last = await join(relay, ownerStore, 'owner');
    objects.delete(`vaults/${last.record.vaultId}`);
    await leaveVault(relay, last.store, last.record);
    expect(await last.store.load()).toBeNull();
  });

  it('keeps the record after a failure, and refuses a reader device', async () => {
    const { relay, ownerStore, failWhen, bucket } = await setup();
    const reader = await join(relay, ownerStore, 'reader');
    expect(await reasonOf(leaveVault(relay, reader.store, reader.record))).toEqual({
      reason: 'reader',
    });
    expect(await reader.store.load()).not.toBeNull();
    const leaving = await join(relay, ownerStore, 'owner');
    failWhen(request => request.method === 'GET');
    expect(await reasonOf(leaveVault(relay, leaving.store, leaving.record))).toMatchObject({
      reason: 'relay',
      status: 0,
    });
    failWhen(null);
    const put = bucket.put.bind(bucket);
    bucket.put = async (key, value, options) => {
      if (key.startsWith('vaults/')) await put(key, value);
      return put(key, value, options);
    };
    expect(await reasonOf(leaveVault(relay, leaving.store, leaving.record))).toEqual({
      reason: 'relay',
      status: 412,
      error: 'changed',
    });
    expect(await leaving.store.load()).not.toBeNull();
  });
});

describe('recovery code', () => {
  it('recovers on a new device, makes a new code, and the old code stops working', async () => {
    const { relay, ownerStore, recoveryCode, objects, headerOf } = await setup();
    const oldValues = await deriveRecoveryValues(
      (await parseRecoveryCode(recoveryCode)) as Uint8Array<ArrayBuffer>
    );
    const store = createMemoryKeyStore();
    const recovered = await recoverWithCode(relay, store, recoveryCode, 'Laptop');
    expect(recovered.record.role).toBe('owner');
    expect(recovered.recoveryCode).not.toBe(recoveryCode);
    expect(await store.load()).toEqual(recovered.record);
    expect(await daysOf(relay, store)).toEqual(days);
    // The first owner device follows the new signing key
    expect(await daysOf(relay, ownerStore)).toEqual(days);
    // The old recovery member and the old lookup object are gone
    expect(objects.has(`recovery/${oldValues.lookupId}`)).toBe(false);
    const oldHash = toBase64Url(await sha256(utf8(oldValues.accessToken)));
    expect(headerOf().keyring.some(m => m.tokenHash === oldHash)).toBe(false);
    expect(
      await reasonOf(recoverWithCode(relay, createMemoryKeyStore(), recoveryCode, 'Laptop'))
    ).toMatchObject({ reason: 'relay', status: 404 });
    // Each owner except the recovery member has the new lookup copy, and the new code works
    const session = await openSession(relay, store, recovered.record);
    expect(session.entry.lookup).toBeDefined();
    const again = await recoverWithCode(
      relay,
      createMemoryKeyStore(),
      recovered.recoveryCode,
      'Laptop'
    );
    expect(again.record.vaultId).toBe(recovered.record.vaultId);
    // The names stay through the rekeys of the new codes. The recovery member has no name.
    const names = await memberNames(await openSession(relay, store, (await store.load()) as never));
    expect(names.map(member => member.name)).toEqual(['Phone', 'Laptop', 'Laptop', null]);
  });

  it('gives the recovered device a lookup copy, so that it makes the new code again after a failure', async () => {
    const { relay, recoveryCode, failWhen, headerOf } = await setup();
    let puts = 0;
    failWhen(request => {
      if (request.method !== 'PUT' || !request.url.includes('/vaults/')) return false;
      puts += 1;
      return puts === 2;
    });
    const store = createMemoryKeyStore();
    expect(await reasonOf(recoverWithCode(relay, store, recoveryCode, 'Laptop'))).toMatchObject({
      reason: 'relay',
      status: 0,
    });
    failWhen(null);
    const record = (await store.load()) as DeviceRecord;
    expect(headerOf().keyring.find(m => m.id === record.memberId)?.lookup).toBeDefined();
    const next = await newRecoveryCode(relay, store, record);
    expect(
      await reasonOf(recoverWithCode(relay, createMemoryKeyStore(), recoveryCode, 'Laptop'))
    ).toMatchObject({ reason: 'relay' });
    expect(
      (await recoverWithCode(relay, createMemoryKeyStore(), next.recoveryCode, 'Laptop')).record
        .vaultId
    ).toBe(record.vaultId);
  });

  it('removes the recovery member of the current code when another owner makes a new code during the recovery', async () => {
    const { relay, ownerStore, recoveryCode, owner, headerOf, objects } = await setup();
    let codeOfOwner = '';
    let puts = 0;
    const racing: RelayClient = {
      ...relay,
      putVault: async (...args) => {
        const result = await relay.putVault(...args);
        puts += 1;
        if (puts === 1)
          codeOfOwner = (await newRecoveryCode(relay, ownerStore, await owner())).recoveryCode;
        return result;
      },
    };
    const recovered = await recoverWithCode(racing, createMemoryKeyStore(), recoveryCode, 'Laptop');
    const values = await deriveRecoveryValues(
      (await parseRecoveryCode(codeOfOwner)) as Uint8Array<ArrayBuffer>
    );
    const hash = toBase64Url(await sha256(utf8(values.accessToken)));
    expect(headerOf().keyring.some(m => m.tokenHash === hash)).toBe(false);
    expect(objects.has(`recovery/${values.lookupId}`)).toBe(false);
    expect(
      (await recoverWithCode(relay, createMemoryKeyStore(), recovered.recoveryCode, 'Laptop'))
        .record.vaultId
    ).toBe(recovered.record.vaultId);
  });

  it('makes a new code on an owner device from its lookup copy', async () => {
    const { relay, ownerStore, recoveryCode, owner, objects } = await setup();
    const oldValues = await deriveRecoveryValues(
      (await parseRecoveryCode(recoveryCode)) as Uint8Array<ArrayBuffer>
    );
    const result = await newRecoveryCode(relay, ownerStore, await owner());
    const values = await deriveRecoveryValues(
      (await parseRecoveryCode(result.recoveryCode)) as Uint8Array<ArrayBuffer>
    );
    expect(objects.get(`recovery/${values.lookupId}`)?.customMetadata).toEqual({
      vaultId: result.record.vaultId,
    });
    expect(objects.has(`recovery/${oldValues.lookupId}`)).toBe(false);
    // The new recovery blob names the current signing key and counter
    const header = (
      readVaultObject(objects.get(`vaults/${result.record.vaultId}`)?.value as string) as {
        header: VaultHeader;
      }
    ).header;
    const blob = await unwrapWithKey(
      header.recoveryBlob as never,
      values.wrappingKey,
      recoveryBlobContext(result.record.vaultId, values.lookupId)
    );
    expect(JSON.parse(new TextDecoder().decode(blob as Uint8Array))).toMatchObject({
      signingPublicKey: result.record.trustedSigningKey,
      counter: header.counter,
    });
  });

  it('gives errors for a code that is not valid, a lookup object that does not decrypt, and a failed write', async () => {
    const { relay, ownerStore, recoveryCode, objects, owner, failWhen, bucket } = await setup();
    expect(
      await reasonOf(recoverWithCode(relay, createMemoryKeyStore(), 'not a code', 'Laptop'))
    ).toEqual({
      reason: 'code',
    });
    expect(
      await reasonOf(
        recoverWithCode(
          relay,
          createMemoryKeyStore(),
          await formatRecoveryCode(newRecoverySecret()),
          'Laptop'
        )
      )
    ).toMatchObject({ reason: 'relay', status: 404 });
    const values = await deriveRecoveryValues(
      (await parseRecoveryCode(recoveryCode)) as Uint8Array<ArrayBuffer>
    );
    const key = `recovery/${values.lookupId}`;
    const stored = objects.get(key);
    if (!stored) throw new Error('No lookup object');
    for (const value of ['not json', '{}', JSON.stringify({ iv: 'AA', data: 'AA' })]) {
      objects.set(key, { ...stored, value });
      expect(
        await reasonOf(recoverWithCode(relay, createMemoryKeyStore(), recoveryCode, 'Laptop'))
      ).toEqual({
        reason: 'code',
      });
    }
    objects.set(key, stored);
    failWhen(request => request.method === 'PUT' && request.url.includes('/recovery/'));
    expect(await reasonOf(newRecoveryCode(relay, ownerStore, await owner()))).toMatchObject({
      reason: 'relay',
      status: 0,
    });
    failWhen(null);
    const put = bucket.put.bind(bucket);
    bucket.put = async (k, value, options) => {
      if (k.startsWith('vaults/')) await put(k, value);
      return put(k, value, options);
    };
    expect(await reasonOf(newRecoveryCode(relay, ownerStore, await owner()))).toEqual({
      reason: 'relay',
      status: 412,
      error: 'changed',
    });
  });

  it('gives a relay error when the recovery member is removed, or the vault changes during the recovery', async () => {
    const { relay, recoveryCode, bucket, headerOf, ownerStore, owner } = await setup();
    const put = bucket.put.bind(bucket);
    bucket.put = async (k, value, options) => {
      if (k.startsWith('vaults/')) await put(k, value);
      return put(k, value, options);
    };
    expect(
      await reasonOf(recoverWithCode(relay, createMemoryKeyStore(), recoveryCode, 'Laptop'))
    ).toEqual({
      reason: 'relay',
      status: 412,
      error: 'changed',
    });
    bucket.put = put;
    // A vault without the recovery member: the token of the code stops working
    const recoveryId = headerOf().keyring.find(m => m.lookup === undefined)?.id as string;
    const session = await openSession(relay, ownerStore, await owner());
    await writeSession(relay, ownerStore, session, {
      keyring: session.header.keyring.filter(m => m.id !== recoveryId),
    });
    expect(
      await reasonOf(recoverWithCode(relay, createMemoryKeyStore(), recoveryCode, 'Laptop'))
    ).toMatchObject({ reason: 'relay', status: 401 });
  });

  it('gives a keys error for a recovery blob that is not valid, and removed for a vault without a blob', async () => {
    const { relay, recoveryCode } = await setup();
    const values = await deriveRecoveryValues(
      (await parseRecoveryCode(recoveryCode)) as Uint8Array<ArrayBuffer>
    );
    /** A relay client that changes the recovery blob of the vault that it gives. */
    const withBlob = (blob: unknown): RelayClient => ({
      ...relay,
      getVault: async (vaultId, token) => {
        const result = await relay.getVault(vaultId, token);
        if (!result.ok) return result;
        const object = JSON.parse(result.text);
        const header = JSON.parse(object.header);
        if (blob === undefined) delete header.recoveryBlob;
        else header.recoveryBlob = blob;
        return { ...result, text: JSON.stringify({ ...object, header: JSON.stringify(header) }) };
      },
    });
    const sealed = (content: unknown) => async (vaultId: string) =>
      wrapWithKey(
        utf8(JSON.stringify(content)),
        values.wrappingKey,
        recoveryBlobContext(vaultId, values.lookupId)
      );
    const vaultId = new TextDecoder().decode(
      (await unwrapWithKey(
        JSON.parse(((await relay.getRecovery(values.lookupId)) as { text: string }).text),
        values.lookupKey,
        lookupObjectContext(values.lookupId)
      )) as Uint8Array
    );
    expect(
      await reasonOf(
        recoverWithCode(withBlob(undefined), createMemoryKeyStore(), recoveryCode, 'Laptop')
      )
    ).toEqual({ reason: 'removed' });
    const bad = [
      { iv: toBase64Url(randomBytes(12)), data: toBase64Url(randomBytes(32)) },
      await wrapWithKey(
        utf8('not json'),
        values.wrappingKey,
        recoveryBlobContext(vaultId, values.lookupId)
      ),
      await sealed({ privateKey: 'AA', signingPublicKey: 'k', counter: 1 })(vaultId),
      await sealed({ privateKey: '%', signingPublicKey: 'k', counter: 1 })(vaultId),
      await sealed({ privateKey: 'AA', signingPublicKey: 7, counter: 1 })(vaultId),
      await sealed({ privateKey: 'AA', signingPublicKey: 'k', counter: '1' })(vaultId),
    ];
    for (const blob of bad)
      expect(
        await reasonOf(
          recoverWithCode(withBlob(blob), createMemoryKeyStore(), recoveryCode, 'Laptop')
        )
      ).toEqual({ reason: 'keys' });
  });

  it('gives a keys error for a new code without a lookup copy', async () => {
    const { relay, ownerStore, owner } = await setup();
    const session = await openSession(relay, ownerStore, await owner());
    const keyring = session.header.keyring.map(({ lookup: _lookup, ...m }) => m);
    await writeSession(relay, ownerStore, session, { keyring });
    expect(await reasonOf(newRecoveryCode(relay, ownerStore, await owner()))).toEqual({
      reason: 'keys',
    });
    // A rekey without a lookup copy would remove the copy of each owner
    const reader = await join(relay, ownerStore, 'reader');
    expect(
      await reasonOf(removeMember(relay, ownerStore, await owner(), reader.record.memberId))
    ).toEqual({ reason: 'keys' });
  });
});

describe('lookupCopyOf', () => {
  it('gives the recovery member of a copy, or null', () => {
    expect(
      lookupCopyOf(utf8(JSON.stringify({ lookupId: 'l', memberId: 'm', object: '{}' })))
    ).toEqual({ lookupId: 'l', memberId: 'm' });
    expect(lookupCopyOf(null)).toBeNull();
    expect(lookupCopyOf(utf8('not json'))).toBeNull();
    expect(lookupCopyOf(utf8(JSON.stringify({ lookupId: 'l' })))).toBeNull();
  });
});
