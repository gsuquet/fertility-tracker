/**
 * The app lock: a passcode that encrypts the chart in the browser storage. A random 256-bit
 * storage key encrypts each value with AES-256-GCM. A key from the passcode, with PBKDF2-SHA256 as
 * for the encrypted backup file, wraps the storage key. Only WebCrypto: no cryptography library.
 */
import { PBKDF2_ITERATIONS, derivePasswordKey } from './encryptedBackup';
import { fromBase64Url, randomBytes, toBase64Url, utf8 } from './vault/bytes';

/** The shortest passcode that the app lock accepts. */
export const MIN_PASSCODE_LENGTH = 6;

/** The minutes in the background after which the app locks. */
export const LOCK_AFTER_MINUTES = [1, 5, 15] as const;
export type LockAfter = (typeof LOCK_AFTER_MINUTES)[number];

const FORMAT = 1;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEY_BYTES = 32;
/** The start of a value that the storage key encrypted. A JSON value never starts with it. */
const SEALED_PREFIX = `ftlock:${FORMAT}:`;

/** The record of the lock, in the storage without encryption: the lock screen needs it. */
export interface LockRecord {
  lock: typeof FORMAT;
  iterations: number;
  salt: string;
  iv: string;
  key: string;
  after: LockAfter;
}

const wrapData = (record: Pick<LockRecord, 'iterations' | 'salt'>) =>
  utf8(`fertility-tracker-lock:${FORMAT}:${record.iterations}:${record.salt}`);

const importStorageKey = (raw: Uint8Array<ArrayBuffer>) =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** A new lock with a new storage key. The storage key is not extractable. */
export async function createLock(
  passcode: string,
  after: LockAfter = 5
): Promise<{ record: LockRecord; key: CryptoKey }> {
  const raw = randomBytes(KEY_BYTES);
  const salt = toBase64Url(randomBytes(SALT_BYTES));
  const iv = randomBytes(IV_BYTES);
  const params = { iterations: PBKDF2_ITERATIONS, salt };
  const wrapping = await derivePasswordKey(passcode, utf8(salt), params.iterations);
  const wrapped = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: wrapData(params) },
    wrapping,
    raw
  );
  const record: LockRecord = {
    lock: FORMAT,
    ...params,
    iv: toBase64Url(iv),
    key: toBase64Url(new Uint8Array(wrapped)),
    after,
  };
  return { record, key: await importStorageKey(raw) };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The lock record of the stored text, or null when the text is not one. */
export function parseLockRecord(text: string | null): LockRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
  if (!isRecord(value) || value.lock !== FORMAT) return null;
  const { iterations, salt, iv, key, after } = value;
  const valid =
    Number.isInteger(iterations) &&
    (iterations as number) >= PBKDF2_ITERATIONS &&
    (iterations as number) <= 10 * PBKDF2_ITERATIONS &&
    fromBase64Url(salt)?.length === SALT_BYTES &&
    fromBase64Url(iv)?.length === IV_BYTES &&
    (fromBase64Url(key)?.length ?? 0) > 0 &&
    LOCK_AFTER_MINUTES.includes(after as LockAfter);
  return valid ? (value as unknown as LockRecord) : null;
}

/** The storage key of the lock, or null for a wrong passcode. */
export async function unlock(record: LockRecord, passcode: string): Promise<CryptoKey | null> {
  try {
    const wrapping = await derivePasswordKey(passcode, utf8(record.salt), record.iterations);
    const raw = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: fromBase64Url(record.iv) as Uint8Array<ArrayBuffer>,
        additionalData: wrapData(record),
      },
      wrapping,
      fromBase64Url(record.key) as Uint8Array<ArrayBuffer>
    );
    return await importStorageKey(new Uint8Array(raw));
  } catch {
    return null;
  }
}

/** True for a value that the storage key encrypted. */
export const isSealed = (value: string | null): value is string =>
  value?.startsWith(SEALED_PREFIX) === true;

/** Encrypts the value of a storage key. The name of the key is the additional data. */
export async function sealValue(key: CryptoKey, name: string, value: string): Promise<string> {
  const iv = randomBytes(IV_BYTES);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(name) },
    key,
    utf8(value)
  );
  return `${SEALED_PREFIX}${toBase64Url(iv)}.${toBase64Url(new Uint8Array(data))}`;
}

/** The value of a sealed text, or null when the key, the name or the text is wrong. */
export async function openValue(
  key: CryptoKey,
  name: string,
  sealed: string
): Promise<string | null> {
  if (!isSealed(sealed)) return null;
  const [iv, data] = sealed.slice(SEALED_PREFIX.length).split('.');
  const ivBytes = fromBase64Url(iv);
  const dataBytes = fromBase64Url(data);
  if (ivBytes?.length !== IV_BYTES || !dataBytes) return null;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes, additionalData: utf8(name) },
      key,
      dataBytes
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}
