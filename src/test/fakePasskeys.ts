/**
 * A WebAuthn in memory for the tests of the passkey of the app lock. The PRF secret of a
 * credential for a salt is the SHA-256 of the credential id and the salt, as a real device gives
 * the same secret for the same passkey and salt.
 */
import { vi } from 'vitest';

export interface FakePasskeyOptions {
  /** The device can check the person. */
  supported?: boolean;
  /** `create` gives the PRF secret, or only says that PRF is on, or has no PRF. */
  prfAtCreate?: 'secret' | 'enabled' | 'none';
  /** The person cancels, or the device refuses. */
  refuse?: boolean;
  /** `get` gives no PRF secret. */
  noSecretAtGet?: boolean;
  /** The secret comes as a view of a larger buffer, as some browsers give it. */
  asView?: boolean;
}

const secretOf = async (id: Uint8Array, salt: BufferSource) => {
  const bytes = new Uint8Array([...id, ...new Uint8Array(salt as ArrayBuffer)]);
  return crypto.subtle.digest('SHA-256', bytes);
};

const view = (buffer: ArrayBuffer) => {
  const large = new Uint8Array(buffer.byteLength + 8);
  large.set(new Uint8Array(buffer), 4);
  return large.subarray(4, 4 + buffer.byteLength);
};

export function installFakePasskeys(options: FakePasskeyOptions = {}) {
  const { supported = true, prfAtCreate = 'secret', refuse = false } = options;
  const shape = (buffer: ArrayBuffer) => (options.asView ? view(buffer) : buffer);
  let next = 0;
  const create = vi.fn(async ({ publicKey }: { publicKey: PublicKeyCredentialCreationOptions }) => {
    if (refuse) throw new DOMException('Cancelled', 'NotAllowedError');
    next += 1;
    const rawId = new Uint8Array([next, 1, 2, 3]).buffer;
    const salt = (publicKey.extensions as { prf: { eval: { first: BufferSource } } }).prf.eval
      .first;
    const secret = await secretOf(new Uint8Array(rawId), salt);
    const prf =
      prfAtCreate === 'secret'
        ? { enabled: true, results: { first: shape(secret) } }
        : prfAtCreate === 'enabled'
          ? { enabled: true }
          : {};
    return { rawId, getClientExtensionResults: () => ({ prf }) };
  });
  const get = vi.fn(async ({ publicKey }: { publicKey: PublicKeyCredentialRequestOptions }) => {
    if (refuse) throw new DOMException('Cancelled', 'NotAllowedError');
    const id = publicKey.allowCredentials?.[0]?.id as Uint8Array;
    const salt = (publicKey.extensions as { prf: { eval: { first: BufferSource } } }).prf.eval
      .first;
    const secret = await secretOf(new Uint8Array(id), salt);
    const prf = options.noSecretAtGet ? { enabled: true } : { results: { first: shape(secret) } };
    return { getClientExtensionResults: () => ({ prf }) };
  });
  Object.defineProperty(navigator, 'credentials', {
    value: { create, get },
    configurable: true,
  });
  vi.stubGlobal('PublicKeyCredential', {
    isUserVerifyingPlatformAuthenticatorAvailable: async () => supported,
  });
  return { create, get };
}

export function removeFakePasskeys() {
  Reflect.deleteProperty(navigator, 'credentials');
  vi.unstubAllGlobals();
}
