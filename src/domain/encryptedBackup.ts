/**
 * The encrypted backup file. The browser makes an AES-256-GCM key from the
 * password with PBKDF2-SHA256, so the password and the key never leave the device. The plain
 * text is gzip-compressed and padded to steps of 16 KB, so the file size does not show how many
 * days the user recorded. Only WebCrypto and CompressionStream: no cryptography library.
 */

import { isRecord, parseJson } from './json';
import { IV_BYTES } from './vault/aesGcm';
import { fromBase64, randomBytes, toBase64, utf8 } from './vault/bytes';
import { compressAndPad, unpadAndDecompress } from './vault/paddedGzip';

/** The shortest password that **Back up with a password** accepts. */
export const MIN_PASSWORD_LENGTH = 12;

/** The PBKDF2 iterations that the application writes, and the lowest that it reads. */
export const PBKDF2_ITERATIONS = 600000;

/** The highest iterations that the application reads: a higher value only makes the restore hang. */
const MAX_ITERATIONS = 10000000;

const FORMAT_VERSION = 1;
const SALT_BYTES = 16;

/** The fields of an encrypted backup file that the decryption needs. */
export interface EncryptedBackup {
  iterations: number;
  salt: Uint8Array<ArrayBuffer>;
  saltText: string;
  iv: Uint8Array<ArrayBuffer>;
  data: Uint8Array<ArrayBuffer>;
}

/** The bytes of a base64 text, or null when the text is not base64. */
const bytesOf = (value: unknown): Uint8Array<ArrayBuffer> | null => {
  if (typeof value !== 'string') return null;
  try {
    return fromBase64(value);
  } catch {
    return null;
  }
};

/** Binds the salt and the iterations to the ciphertext: a change of either makes the decryption fail. */
const additionalData = (iterations: number, saltText: string) =>
  utf8(`fertility-tracker-encrypted-backup:${FORMAT_VERSION}:${iterations}:${saltText}`);

/** The AES-256-GCM key of a password, with PBKDF2-SHA256. The app lock uses it too. */
export const derivePasswordKey = async (
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
) => {
  const base = await crypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
};

/** Encrypts the JSON text of a backup with the password. Gives the JSON text of the file. */
export async function encryptBackup(text: string, password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const saltText = toBase64(salt);
  const key = await derivePasswordKey(password, salt, PBKDF2_ITERATIONS);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: additionalData(PBKDF2_ITERATIONS, saltText) },
    key,
    await compressAndPad(text)
  );
  return JSON.stringify({
    encryptedBackup: FORMAT_VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: saltText },
    cipher: { name: 'AES-GCM', iv: toBase64(iv) },
    data: toBase64(new Uint8Array(ciphertext)),
  });
}

/** Reads the fields of an encrypted backup file. Null when the text is not one. */
export function parseEncryptedBackup(text: string): EncryptedBackup | null {
  const file = parseJson(text);
  if (!isRecord(file) || file.encryptedBackup !== FORMAT_VERSION) return null;
  const { kdf, cipher } = file;
  if (!isRecord(kdf) || kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256') return null;
  if (!isRecord(cipher) || cipher.name !== 'AES-GCM') return null;
  const { iterations } = kdf;
  if (
    typeof iterations !== 'number' ||
    !Number.isInteger(iterations) ||
    iterations < PBKDF2_ITERATIONS ||
    iterations > MAX_ITERATIONS
  ) {
    return null;
  }
  const salt = bytesOf(kdf.salt);
  const iv = bytesOf(cipher.iv);
  const data = bytesOf(file.data);
  if (salt?.length !== SALT_BYTES || iv?.length !== IV_BYTES || !data?.length) return null;
  return { iterations, salt, saltText: kdf.salt as string, iv, data };
}

/**
 * Decrypts an encrypted backup with the password. Gives the JSON text of the backup, or null:
 * a wrong password and a changed file give the same result.
 */
export async function decryptBackup(
  backup: EncryptedBackup,
  password: string
): Promise<string | null> {
  try {
    const key = await derivePasswordKey(password, backup.salt, backup.iterations);
    const padded = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: backup.iv,
          additionalData: additionalData(backup.iterations, backup.saltText),
        },
        key,
        backup.data
      )
    );
    return await unpadAndDecompress(padded);
  } catch {
    return null;
  }
}
