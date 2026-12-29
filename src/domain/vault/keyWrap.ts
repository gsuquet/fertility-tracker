/**
 * Wrapped keys. An owner device wraps the data key and the signing key for each
 * member with an ephemeral ECDH key, HKDF-SHA256 and AES-256-GCM. The additional data binds the
 * vault, the member, the key id and the purpose.
 */
import { hkdfKey, openBytes, sealBytes } from './aesGcm';
import type { SealedBytes } from './aesGcm';
import { digestOf, fromBase64Url, newId, toBase64Url, utf8 } from './bytes';

export type KeyPurpose = 'data' | 'signing' | 'lookup' | 'earlier' | 'recovery' | 'name';

export interface KeyContext {
  vaultId: string;
  memberId: string;
  keyId: string;
  purpose: KeyPurpose;
}

export interface WrappedKey extends SealedBytes {
  epk: string;
}

/** The fixed value of a context field that has no member or no key id. */
export const NO_ID = '-';

/** The context of the recovery blob. The recovering device knows only the code and the vault id. */
export const recoveryBlobContext = (vaultId: string, lookupId: string): KeyContext => ({
  vaultId,
  memberId: lookupId,
  keyId: NO_ID,
  purpose: 'recovery',
});

/** The context of an earlier data key, encrypted with the current data key. */
export const earlierKeyContext = (vaultId: string, earlierKeyId: string): KeyContext => ({
  vaultId,
  memberId: NO_ID,
  keyId: earlierKeyId,
  purpose: 'earlier',
});

/** The context of the `recovery/<lookup id>` object, encrypted with the lookup key. */
export const lookupObjectContext = (lookupId: string): KeyContext => ({
  vaultId: NO_ID,
  memberId: lookupId,
  keyId: NO_ID,
  purpose: 'lookup',
});

export const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

export const rawPublicKey = async (key: CryptoKey) =>
  toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', key)));

/** The key pair and the access token of a new device. The private key never leaves the device. */
export async function newDeviceKeys() {
  const pair = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
  const token = newId(32);
  return {
    privateKey: pair.privateKey,
    publicKey: await rawPublicKey(pair.publicKey),
    token,
    tokenHash: await digestOf(token),
  };
}

const additionalData = (context: KeyContext) =>
  utf8(
    `fertility-tracker-key:1:${context.vaultId}:${context.memberId}:${context.keyId}:${context.purpose}`
  );

/** The AES-GCM key of an ECDH shared secret, with HKDF-SHA256. */
const sharedKey = async (privateKey: CryptoKey, publicKey: CryptoKey) => {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
  return hkdfKey(bits, utf8('fertility-tracker-wrap:1'), new Uint8Array());
};

/** Imports a raw P-256 public key for ECDH. Null when the bytes are not a valid point. */
export const importEcdhPublicKey = (raw: string) => importRawPublicKey(raw, ECDH, []);

/** Imports a raw P-256 public key. Null when the bytes are not a valid point. */
export async function importRawPublicKey(
  raw: string,
  algorithm: EcKeyImportParams,
  usages: KeyUsage[]
): Promise<CryptoKey | null> {
  const bytes = fromBase64Url(raw);
  if (!bytes) return null;
  try {
    return await crypto.subtle.importKey('raw', bytes, algorithm, true, usages);
  } catch {
    return null;
  }
}

/** Encrypts the bytes with an AES-GCM key that the device has. */
export const wrapWithKey = (bytes: Uint8Array<ArrayBuffer>, key: CryptoKey, context: KeyContext) =>
  sealBytes(key, bytes, additionalData(context));

/** The bytes of `wrapWithKey()`, or null when the key, the context or the data is wrong. */
export const unwrapWithKey = (sealed: SealedBytes, key: CryptoKey, context: KeyContext) =>
  openBytes(key, sealed, additionalData(context));

/** Encrypts the bytes for the member with this ECDH public key. */
export async function wrapKey(
  bytes: Uint8Array<ArrayBuffer>,
  publicKey: CryptoKey,
  context: KeyContext
): Promise<WrappedKey> {
  const ephemeral = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const key = await sharedKey(ephemeral.privateKey, publicKey);
  const epk = await rawPublicKey(ephemeral.publicKey);
  return { epk, ...(await wrapWithKey(bytes, key, context)) };
}

/** The bytes of `wrapKey()` for the member with this ECDH private key, or null. */
export async function unwrapKey(
  wrapped: WrappedKey,
  privateKey: CryptoKey,
  context: KeyContext
): Promise<Uint8Array<ArrayBuffer> | null> {
  const epk = await importEcdhPublicKey(wrapped.epk);
  if (!epk) return null;
  try {
    return await unwrapWithKey(wrapped, await sharedKey(privateKey, epk), context);
  } catch {
    return null;
  }
}
