/**
 * The passkey of the app lock, with WebAuthn and its PRF extension. No server checks the passkey:
 * only its PRF secret matters, and the device gives it only after Face ID, a fingerprint or the
 * PIN of the device. See https://w3c.github.io/webauthn/#prf-extension
 */
import { PASSKEY_SALT_BYTES } from '../domain/appLock';
import { fromBase64Url, randomBytes, toBase64Url } from '../domain/vault/bytes';

export interface PasskeySecret {
  /** The credential id in base64url. */
  id: string;
  /** The PRF salt in base64url. */
  salt: string;
  secret: ArrayBuffer;
}

interface PrfOutputs {
  prf?: { enabled?: boolean; results?: { first?: BufferSource } };
}

const toBuffer = (source: BufferSource): ArrayBuffer =>
  ArrayBuffer.isView(source)
    ? (source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength) as ArrayBuffer)
    : source;

/** True when the device can check the person with Face ID, a fingerprint or its PIN. */
export async function isPasskeySupported(): Promise<boolean> {
  try {
    return (
      (await globalThis.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.()) ===
      true
    );
  } catch {
    return false;
  }
}

/** The PRF secret of the passkey for the salt, or null when the person or the device refuses. */
export async function passkeySecret(id: string, salt: string): Promise<ArrayBuffer | null> {
  try {
    const credential = (await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [
          { type: 'public-key', id: fromBase64Url(id) as Uint8Array<ArrayBuffer> },
        ],
        userVerification: 'required',
        extensions: { prf: { eval: { first: fromBase64Url(salt) as Uint8Array<ArrayBuffer> } } },
      } as PublicKeyCredentialRequestOptions,
    })) as PublicKeyCredential | null;
    const first = (credential?.getClientExtensionResults() as PrfOutputs | undefined)?.prf?.results
      ?.first;
    return first ? toBuffer(first) : null;
  } catch {
    return null;
  }
}

/**
 * Makes a passkey on this device and gives its PRF secret, or null when the person cancels or the
 * device has no PRF. Some devices give the secret only at a sign-in, so a sign-in follows.
 */
export async function createPasskey(name: string): Promise<PasskeySecret | null> {
  const salt = toBase64Url(randomBytes(PASSKEY_SALT_BYTES));
  try {
    const credential = (await navigator.credentials.create({
      publicKey: {
        rp: { name },
        user: { id: randomBytes(16), name, displayName: name },
        challenge: randomBytes(32),
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'preferred',
          userVerification: 'required',
        },
        extensions: { prf: { eval: { first: fromBase64Url(salt) as Uint8Array<ArrayBuffer> } } },
      } as PublicKeyCredentialCreationOptions,
    })) as PublicKeyCredential | null;
    if (!credential) return null;
    const id = toBase64Url(new Uint8Array(credential.rawId));
    const prf = (credential.getClientExtensionResults() as PrfOutputs).prf;
    if (prf?.results?.first) return { id, salt, secret: toBuffer(prf.results.first) };
    if (prf?.enabled !== true) return null;
    const secret = await passkeySecret(id, salt);
    return secret ? { id, salt, secret } : null;
  } catch {
    return null;
  }
}
