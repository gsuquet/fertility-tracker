/** AES-256-GCM with a random IV, and the HKDF-SHA256 keys for it. */
import { isRecord } from '../json';
import { fromBase64Url, isText, randomBytes, toBase64Url } from './bytes';

export interface SealedBytes {
  iv: string;
  data: string;
}

export const IV_BYTES = 12;

export const isSealed = (value: unknown): value is SealedBytes =>
  isRecord(value) && isText(value.iv) && isText(value.data);

/** Encrypts the bytes. The additional data must be the same to decrypt them. */
export async function sealBytes(
  key: CryptoKey,
  bytes: Uint8Array<ArrayBuffer>,
  additionalData: Uint8Array<ArrayBuffer>
): Promise<SealedBytes> {
  const iv = randomBytes(IV_BYTES);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes);
  return { iv: toBase64Url(iv), data: toBase64Url(new Uint8Array(data)) };
}

/** The bytes of `sealBytes()`, or null when the key, the additional data or the text is wrong. */
export async function openBytes(
  key: CryptoKey,
  sealed: { iv: unknown; data: unknown },
  additionalData: Uint8Array<ArrayBuffer>
): Promise<Uint8Array<ArrayBuffer> | null> {
  const iv = fromBase64Url(sealed.iv);
  const data = fromBase64Url(sealed.data);
  if (iv?.length !== IV_BYTES || !data) return null;
  const params = { name: 'AES-GCM', iv, additionalData };
  const plain = await crypto.subtle.decrypt(params, key, data).catch(() => null);
  return plain && new Uint8Array(plain);
}

export const importAesKey = (raw: Uint8Array<ArrayBuffer>) =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** The AES-GCM key of a secret, with HKDF-SHA256. */
export async function hkdfKey(
  secret: BufferSource,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
