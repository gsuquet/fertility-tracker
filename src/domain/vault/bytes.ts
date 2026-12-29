/** Byte helpers: base64, base64url, random bytes and SHA-256. */

const CHUNK = 8192;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // In chunks: a call with too many arguments overflows the stack
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return btoa(binary);
}

/** The bytes of a base64 text. It throws when the text is not base64. */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  // A loop: Uint8Array.from() with a map function is ten times slower on a vault
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Base64url without padding. */
export const toBase64Url = (bytes: Uint8Array): string =>
  toBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

const BASE64URL = /^[A-Za-z0-9_-]*$/;

/** True for a base64url text, without decoding it. */
export const isBase64Url = (value: unknown): value is string =>
  typeof value === 'string' && BASE64URL.test(value) && value.length % 4 !== 1;

/** The bytes of a base64url text, or null when the text is not base64url. */
export function fromBase64Url(value: unknown): Uint8Array<ArrayBuffer> | null {
  if (!isBase64Url(value)) return null;
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
  return fromBase64(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
}

/** True for a base64url text of at least one byte. */
export const isText = (value: unknown): value is string => isBase64Url(value) && value.length > 0;

/** True for the base64url text of exactly this number of bytes, without extra bits. */
export const hasBytes = (value: unknown, length: number): value is string => {
  const bytes = fromBase64Url(value);
  return bytes?.length === length && toBase64Url(bytes) === value;
};

export const randomBytes = (length: number): Uint8Array<ArrayBuffer> =>
  crypto.getRandomValues(new Uint8Array(length));

export const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

/** The SHA-256 of a text, in base64url. */
export const digestOf = async (text: string) => toBase64Url(await sha256(utf8(text)));

export const newId = (length: number) => toBase64Url(randomBytes(length));
