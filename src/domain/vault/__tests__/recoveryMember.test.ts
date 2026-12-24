import { describe, expect, it } from 'vitest';
import { fromBase64Url, sha256, toBase64Url, utf8 } from '../bytes';
import { lookupObjectContext, recoveryBlobContext, unwrapWithKey } from '../keyWrap';
import type { SealedBytes } from '../keyWrap';
import { deriveRecoveryValues, parseRecoveryCode } from '../recoveryCode';
import { lookupCopyOf, newRecoveryMember, readRecoveryCode } from '../recoveryMember';
import type { RecoveryCodeReader } from '../recoveryMember';
import type { VaultHeader } from '../vaultObject';

const textOf = (bytes: Uint8Array | null) => new TextDecoder().decode(bytes as Uint8Array);

const made = async () => {
  const recovery = await newRecoveryMember('vault');
  const secret = (await parseRecoveryCode(recovery.code)) as Uint8Array<ArrayBuffer>;
  const reader = (await readRecoveryCode(recovery.code)) as RecoveryCodeReader;
  return { recovery, reader, values: await deriveRecoveryValues(secret) };
};

describe('stored shapes of the recovery member', () => {
  // Codes and vaults of earlier versions use these exact shapes: never change them
  it('writes the exact text of the lookup object, the lookup copy and the recovery blob', async () => {
    const { recovery, values } = await made();
    const { member, lookupId, lookupObject, lookupCopy } = recovery;
    expect(lookupId).toBe(values.lookupId);
    expect(lookupObject).toMatch(/^\{"iv":"[\w-]{16}","data":"[\w-]+"\}$/);
    const vaultId = await unwrapWithKey(
      JSON.parse(lookupObject) as SealedBytes,
      values.lookupKey,
      lookupObjectContext(lookupId)
    );
    expect(textOf(vaultId)).toBe('vault');
    expect(textOf(lookupCopy)).toBe(
      `{"lookupId":"${lookupId}","object":${JSON.stringify(lookupObject)},"memberId":"${member.id}"}`
    );
    const blob = textOf(
      await unwrapWithKey(
        await recovery.sealBlob('signing', 7),
        values.wrappingKey,
        recoveryBlobContext('vault', lookupId)
      )
    );
    const { privateKey } = JSON.parse(blob);
    expect(blob).toBe(`{"privateKey":"${privateKey}","signingPublicKey":"signing","counter":7}`);
  });

  it('makes an owner with the token of the code and the public key of the blob', async () => {
    const { recovery, values } = await made();
    const { member } = recovery;
    expect(member).toEqual({
      id: expect.stringMatching(/^[\w-]{11}$/),
      role: 'owner',
      publicKey: expect.any(String),
      tokenHash: toBase64Url(await sha256(utf8(values.accessToken))),
    });
    const blob = await unwrapWithKey(
      await recovery.sealBlob('signing', 7),
      values.wrappingKey,
      recoveryBlobContext('vault', recovery.lookupId)
    );
    const pkcs8 = fromBase64Url(JSON.parse(textOf(blob)).privateKey) as Uint8Array<ArrayBuffer>;
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const key = await crypto.subtle.importKey('pkcs8', pkcs8, curve, true, ['deriveBits']);
    const { x, y } = await crypto.subtle.exportKey('jwk', key);
    const point = fromBase64Url(member.publicKey) as Uint8Array<ArrayBuffer>;
    expect(point).toHaveLength(65);
    expect([toBase64Url(point.slice(1, 33)), toBase64Url(point.slice(33))]).toEqual([x, y]);
  });
});

describe('readRecoveryCode', () => {
  it('opens the member that newRecoveryMember() made', async () => {
    const { recovery, reader, values } = await made();
    expect(reader.lookupId).toBe(recovery.lookupId);
    expect(reader.accessToken).toBe(values.accessToken);
    const found = await reader.openLookup(recovery.lookupObject);
    expect(found?.vaultId).toBe('vault');
    const header = {
      keyring: [recovery.member],
      recoveryBlob: await recovery.sealBlob('signing', 7),
    } as unknown as VaultHeader;
    expect(await found?.openMember(header)).toEqual({
      memberId: recovery.member.id,
      publicKey: recovery.member.publicKey,
      privateKey: expect.objectContaining({ type: 'private', extractable: false }),
      signingPublicKey: 'signing',
      counter: 7,
      lookupCopy: recovery.lookupCopy,
    });
    expect(await found?.openMember({ ...header, keyring: [] })).toBe('removed');
  });

  it('gives null for a code that is not valid, and for the lookup object of another code', async () => {
    expect(await readRecoveryCode('not a code')).toBeNull();
    const { reader } = await made();
    const other = await newRecoveryMember('vault');
    expect(await reader.openLookup(other.lookupObject)).toBeNull();
  });
});

describe('lookupCopyOf', () => {
  it('gives the recovery member of a copy, or null', () => {
    expect(
      lookupCopyOf(utf8(JSON.stringify({ lookupId: 'l', memberId: 'm', object: '{}' })))
    ).toEqual({ lookupId: 'l', memberId: 'm' });
    expect(lookupCopyOf(null)).toBeNull();
    expect(lookupCopyOf(utf8('not json'))).toBeNull();
    expect(lookupCopyOf(utf8('null'))).toBeNull();
    expect(lookupCopyOf(utf8(JSON.stringify({ lookupId: 'l' })))).toBeNull();
  });
});
