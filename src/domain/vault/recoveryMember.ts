/**
 * The recovery member: the owner of the vault that has a recovery code instead of a device. This
 * module makes and reads its three stored shapes: the lookup object on the relay, the lookup copy
 * of each owner device, and the recovery blob in the header of the vault.
 */
import { fromBase64Url, randomBytes, sha256, toBase64Url, utf8 } from './bytes';
import { lookupObjectContext, recoveryBlobContext, unwrapWithKey, wrapWithKey } from './keyWrap';
import type { SealedBytes } from './keyWrap';
import {
  deriveRecoveryValues,
  formatRecoveryCode,
  newRecoverySecret,
  parseRecoveryCode,
} from './recoveryCode';
import type { Member, VaultHeader } from './vaultObject';

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const tokenHashOf = async (token: string) => toBase64Url(await sha256(utf8(token)));

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};
const parseBytes = (bytes: Uint8Array<ArrayBuffer>) =>
  parseJson(new TextDecoder().decode(bytes)) as Record<string, unknown> | undefined;

const lookupCopyFor = (lookupId: string, object: string, memberId: string) =>
  utf8(JSON.stringify({ lookupId, object, memberId }));

/** The recovery member of a lookup copy, or null when the copy has none. */
export function lookupCopyOf(
  copy: Uint8Array<ArrayBuffer> | null
): { lookupId: string; memberId: string } | null {
  const value = copy && parseBytes(copy);
  return typeof value?.lookupId === 'string' && typeof value.memberId === 'string'
    ? { lookupId: value.lookupId, memberId: value.memberId }
    : null;
}

export interface NewRecoveryMember {
  /** The code to show to the user. */
  code: string;
  /** The entry for the keyring, before its keys are wrapped. */
  member: Pick<Member, 'id' | 'role' | 'publicKey' | 'tokenHash'>;
  /** The name and the text of the lookup object on the relay. */
  lookupId: string;
  lookupObject: string;
  /** The copy for each owner device. The recovery member itself has none. */
  lookupCopy: Uint8Array<ArrayBuffer>;
  /** The recovery blob for the vault with this signing key and counter. */
  sealBlob(signingPublicKey: string, counter: number): Promise<SealedBytes>;
}

/** Makes a recovery member with a new code. */
export async function newRecoveryMember(vaultId: string): Promise<NewRecoveryMember> {
  const secret = newRecoverySecret();
  const { lookupId, lookupKey, wrappingKey, accessToken } = await deriveRecoveryValues(secret);
  const pair = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const exported = async (format: 'raw' | 'pkcs8', key: CryptoKey) =>
    toBase64Url(new Uint8Array(await crypto.subtle.exportKey(format, key)));
  const privateKey = await exported('pkcs8', pair.privateKey);
  const id = toBase64Url(randomBytes(8));
  const lookupObject = JSON.stringify(
    await wrapWithKey(utf8(vaultId), lookupKey, lookupObjectContext(lookupId))
  );
  return {
    code: await formatRecoveryCode(secret),
    member: {
      id,
      role: 'owner',
      publicKey: await exported('raw', pair.publicKey),
      tokenHash: await tokenHashOf(accessToken),
    },
    lookupId,
    lookupObject,
    lookupCopy: lookupCopyFor(lookupId, lookupObject, id),
    sealBlob: (signingPublicKey, counter) =>
      wrapWithKey(
        utf8(JSON.stringify({ privateKey, signingPublicKey, counter })),
        wrappingKey,
        recoveryBlobContext(vaultId, lookupId)
      ),
  };
}

/** What the recovery member needs to open the vault as an owner. */
export interface OpenedRecoveryMember {
  memberId: string;
  publicKey: string;
  privateKey: CryptoKey;
  signingPublicKey: string;
  counter: number;
  /** The copy for a new owner device, because the recovery member has none. */
  lookupCopy: Uint8Array<ArrayBuffer>;
}

/** The vault of a lookup object. */
export interface OpenedLookup {
  vaultId: string;
  /**
   * The recovery member of the vault. `removed` when the header does not have the member or the
   * blob, and `keys` when the blob is not valid.
   */
  openMember(header: VaultHeader): Promise<OpenedRecoveryMember | 'removed' | 'keys'>;
}

export interface RecoveryCodeReader {
  lookupId: string;
  accessToken: string;
  /** Reads the text of the lookup object. Null when it does not decrypt. */
  openLookup(lookupObject: string): Promise<OpenedLookup | null>;
}

/** Reads the stored shapes with a typed code. Null when the code is not valid. */
export async function readRecoveryCode(code: string): Promise<RecoveryCodeReader | null> {
  const secret = await parseRecoveryCode(code);
  if (!secret) return null;
  const { lookupId, lookupKey, wrappingKey, accessToken } = await deriveRecoveryValues(secret);

  const openLookup = async (lookupObject: string): Promise<OpenedLookup | null> => {
    const sealed = parseJson(lookupObject) as SealedBytes;
    const context = lookupObjectContext(lookupId);
    const bytes = await unwrapWithKey(sealed, lookupKey, context).catch(() => null);
    if (!bytes) return null;
    const vaultId = new TextDecoder().decode(bytes);
    return {
      vaultId,
      async openMember({ keyring, recoveryBlob }) {
        const tokenHash = await tokenHashOf(accessToken);
        const entry = keyring.find(member => member.tokenHash === tokenHash);
        if (!recoveryBlob || !entry) return 'removed';
        const blobContext = recoveryBlobContext(vaultId, lookupId);
        const blobBytes = await unwrapWithKey(recoveryBlob, wrappingKey, blobContext);
        const blob = blobBytes && parseBytes(blobBytes);
        const pkcs8 = fromBase64Url(blob?.privateKey);
        if (
          !pkcs8 ||
          typeof blob?.signingPublicKey !== 'string' ||
          typeof blob.counter !== 'number'
        )
          return 'keys';
        const privateKey = await crypto.subtle
          .importKey('pkcs8', pkcs8, ECDH, false, ['deriveBits'])
          .catch(() => null);
        if (!privateKey) return 'keys';
        return {
          memberId: entry.id,
          publicKey: entry.publicKey,
          privateKey,
          signingPublicKey: blob.signingPublicKey,
          counter: blob.counter,
          lookupCopy: lookupCopyFor(lookupId, lookupObject, entry.id),
        };
      },
    };
  };
  return { lookupId, accessToken, openLookup };
}
