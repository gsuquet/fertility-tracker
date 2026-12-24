/**
 * The app lock: a passcode that encrypts the chart in the browser storage. A random 256-bit
 * storage key encrypts each value with AES-256-GCM. A key from the passcode, with PBKDF2-SHA256 as
 * for the encrypted backup file, wraps the storage key. Only WebCrypto: no cryptography library.
 */
import { PBKDF2_ITERATIONS, derivePasswordKey } from './encryptedBackup';
import { fromBase64Url, randomBytes, toBase64Url, utf8 } from './vault/bytes';

/**
 * The shortest passcode that the app lock accepts. A copy of the browser data lets a thief guess
 * without a limit: a graphics card tries all codes of 6 digits in a minute, and of 12 in years.
 */
export const MIN_PASSCODE_LENGTH = 12;
const MIN_DIFFERENT_CHARACTERS = 5;

/** The reason to refuse a new passcode, or null for a good one. */
export function passcodeProblem(passcode: string): 'short' | 'simple' | null {
  if (passcode.length < MIN_PASSCODE_LENGTH) return 'short';
  if (new Set(passcode).size < MIN_DIFFERENT_CHARACTERS) return 'simple';
  // The same characters again and again, for example 123451234512345
  if (`${passcode}${passcode}`.indexOf(passcode, 1) < passcode.length) return 'simple';
  // A count up or down, for example 123456789012 or abcdefghijkl
  const steps = new Set(
    [...passcode.slice(1)].map(
      (character, i) => (character.charCodeAt(0) - passcode.charCodeAt(i) + 10) % 10
    )
  );
  return steps.size === 1 ? 'simple' : null;
}

/** The minutes in the background after which the app locks. */
export const LOCK_AFTER_MINUTES = [1, 5, 15] as const;
export type LockAfter = (typeof LOCK_AFTER_MINUTES)[number];

const FORMAT = 1;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEY_BYTES = 32;
const TAG_BYTES = 16;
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
  /** Optional. The storage key wrapped with the secret of a passkey: Face ID or a fingerprint. */
  passkey?: PasskeyRecord;
}

/**
 * The passkey of the lock. The PRF extension of WebAuthn gives a secret of the passkey for the
 * salt, only after Face ID, a fingerprint or the PIN of the device. HKDF-SHA256 of that secret
 * wraps the storage key.
 */
export interface PasskeyRecord {
  /** The credential id of the passkey. */
  id: string;
  /** The PRF salt: 32 random bytes. */
  salt: string;
  iv: string;
  key: string;
}

/** The bytes of the PRF salt of a new passkey. */
export const PASSKEY_SALT_BYTES = 32;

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
    LOCK_AFTER_MINUTES.includes(after as LockAfter) &&
    isPasskeyRecord(value.passkey);
  return valid ? (value as unknown as LockRecord) : null;
}

/** The storage key of the lock, or null for a wrong passcode. */
export async function unlock(record: LockRecord, passcode: string): Promise<CryptoKey | null> {
  const raw = await unlockBytes(record, passcode);
  return raw && importStorageKey(raw);
}

/** The bytes of the storage key, or null for a wrong passcode. A new passkey wraps them. */
export async function unlockBytes(
  record: LockRecord,
  passcode: string
): Promise<Uint8Array<ArrayBuffer> | null> {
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
    return new Uint8Array(raw);
  } catch {
    return null;
  }
}

const passkeyData = (id: string) => utf8(`fertility-tracker-lock-passkey:${FORMAT}:${id}`);

/** The AES-256-GCM key of the PRF secret of a passkey. */
async function passkeyWrapping(secret: ArrayBuffer, id: string) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: utf8(`fertility-tracker-lock-passkey:${FORMAT}`),
      info: utf8(id),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/** The lock record with the storage key wrapped with the PRF secret of the passkey. */
export async function withPasskey(
  record: LockRecord,
  raw: Uint8Array<ArrayBuffer>,
  passkey: { id: string; salt: string; secret: ArrayBuffer }
): Promise<LockRecord> {
  const iv = randomBytes(IV_BYTES);
  const wrapped = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: passkeyData(passkey.id) },
    await passkeyWrapping(passkey.secret, passkey.id),
    raw
  );
  return {
    ...record,
    passkey: {
      id: passkey.id,
      salt: passkey.salt,
      iv: toBase64Url(iv),
      key: toBase64Url(new Uint8Array(wrapped)),
    },
  };
}

/** The storage key of the PRF secret of the passkey, or null when the secret is wrong. */
export async function unlockWithPasskey(
  record: LockRecord,
  secret: ArrayBuffer
): Promise<CryptoKey | null> {
  const { passkey } = record;
  if (!passkey) return null;
  try {
    const raw = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: fromBase64Url(passkey.iv) as Uint8Array<ArrayBuffer>,
        additionalData: passkeyData(passkey.id),
      },
      await passkeyWrapping(secret, passkey.id),
      fromBase64Url(passkey.key) as Uint8Array<ArrayBuffer>
    );
    return await importStorageKey(new Uint8Array(raw));
  } catch {
    return null;
  }
}

/** The lock record without its passkey. */
export const withoutPasskey = ({ passkey: _passkey, ...record }: LockRecord): LockRecord => record;

const isPasskeyRecord = (value: unknown): boolean => {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  return (
    (fromBase64Url(value.id)?.length ?? 0) > 0 &&
    fromBase64Url(value.salt)?.length === PASSKEY_SALT_BYTES &&
    fromBase64Url(value.iv)?.length === IV_BYTES &&
    (fromBase64Url(value.key)?.length ?? 0) > 0
  );
};

/** True for a value that the storage key encrypted. */
export const isSealed = (value: string | null): value is string =>
  value?.startsWith(SEALED_PREFIX) === true;

/** The length of the text that `sealValue()` gives for the value. */
export const sealedLength = (value: string): number =>
  SEALED_PREFIX.length +
  Math.ceil((IV_BYTES * 4) / 3) +
  1 +
  Math.ceil(((utf8(value).length + TAG_BYTES) * 4) / 3);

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
