/** The relay of the encrypted sync: the routes in /api/ on an R2 bucket. See docs/relay-api.md. */
import { utf8 } from '../domain/vault/bytes';
import { accessRefusal } from './access';
import type { AccessEnv } from './access';
import { readVaultHeader } from '../domain/vault/vaultObject';
import type { RelayBucket } from './bucket';
import {
  CREATE_ONLY,
  bodyOf,
  etagOf,
  fail,
  isId,
  memberOf,
  noContent,
  notModified,
  ok,
  ownerOf,
  tokenHashOf,
} from './common';
import { INVITE_STEPS, deleteInvite, getInvite, postInvite, putInvite } from './invites';
import type { InviteStep } from './invites';

export interface RelayEnv extends AccessEnv {
  VAULTS?: RelayBucket | undefined;
  RELAY_HOST?: string;
}

export const DEFAULT_RELAY_HOST = 'fertility-tracker.gsuquet.com';
export const MAX_VAULT_BYTES = 1_048_576;
export const MAX_RECOVERY_BYTES = 4096;
/** A new vault has few days. A low limit makes the storage of a stranger expensive. */
export const MAX_NEW_VAULT_BYTES = 262_144;
/** An update can add at most 64 KB to the stored vault, above the limit of a new vault. */
export const MAX_VAULT_GROWTH_BYTES = 65_536;

async function getVault(bucket: RelayBucket, vaultId: string, request: Request) {
  const stored = await bucket.get(`vaults/${vaultId}`);
  if (!stored) return fail(404, 'notFound');
  const text = await stored.text();
  const header = readVaultHeader(text);
  if (!memberOf(header?.keyring ?? [], await tokenHashOf(request))) return fail(401, 'token');
  // The device has this vault already: it skips the download and the decryption
  const ifNoneMatch = request.headers.get('If-None-Match');
  if (ifNoneMatch !== null && etagOf(ifNoneMatch) === stored.etag) return notModified(stored.etag);
  return ok(text, stored.etag);
}

async function putVault(bucket: RelayBucket, vaultId: string, request: Request, now: Date) {
  const text = await bodyOf(request, MAX_VAULT_BYTES);
  if (text === null) return fail(413, 'tooLarge');
  const header = readVaultHeader(text);
  if (!header || header.vaultId !== vaultId) return fail(400, 'invalid');
  const ifMatch = request.headers.get('If-Match');
  const create = request.headers.get('If-None-Match') === '*';
  if (ifMatch === null && !create) return fail(428, 'condition');
  const key = `vaults/${vaultId}`;
  if (ifMatch === null) {
    // A new vault gets no history copy, so a stranger cannot double the storage
    if (utf8(text).length > MAX_NEW_VAULT_BYTES) return fail(413, 'tooLarge');
    if (await bucket.head(key)) return fail(412, 'changed');
    const caller = memberOf(header.keyring, await tokenHashOf(request));
    if (caller?.role !== 'owner') return fail(403, 'owner');
    const created = await bucket.put(key, text, { onlyIf: CREATE_ONLY });
    return created ? ok('{}', created.etag) : fail(412, 'changed');
  }
  const stored = await bucket.get(key);
  if (!stored) return fail(404, 'notFound');
  const storedText = await stored.text();
  const storedHeader = readVaultHeader(storedText);
  const caller = memberOf(storedHeader?.keyring ?? [], await tokenHashOf(request));
  if (!storedHeader || !caller) return fail(401, 'token');
  if (caller.role !== 'owner') return fail(403, 'owner');
  if (etagOf(ifMatch) !== stored.etag) return fail(412, 'changed');
  if (header.counter !== storedHeader.counter + 1) return fail(409, 'counter');
  const limit = Math.max(MAX_NEW_VAULT_BYTES, utf8(storedText).length + MAX_VAULT_GROWTH_BYTES);
  if (utf8(text).length > limit) return fail(413, 'tooLarge');
  const written = await bucket.put(key, text, { onlyIf: { etagMatches: stored.etag } });
  if (!written) return fail(412, 'changed');
  const historyKey = `history/${vaultId}/${now.toISOString().slice(0, 10)}`;
  if (!(await bucket.head(historyKey))) await bucket.put(historyKey, text, { onlyIf: CREATE_ONLY });
  return ok('{}', written.etag);
}

/** Deletes the vault and its history copies. The owner deletes the recovery object first. */
async function deleteVault(bucket: RelayBucket, vaultId: string, request: Request) {
  if (!(await bucket.head(`vaults/${vaultId}`))) return fail(404, 'notFound');
  const refused = await ownerOf(bucket, vaultId, request);
  if (refused) return refused;
  await bucket.delete(`vaults/${vaultId}`);
  let cursor: string | undefined;
  do {
    const page = await bucket.list({
      prefix: `history/${vaultId}/`,
      ...(cursor ? { cursor } : {}),
    });
    for (const { key } of page.objects) await bucket.delete(key);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return noContent();
}

async function getRecovery(bucket: RelayBucket, lookupId: string) {
  const stored = await bucket.get(`recovery/${lookupId}`);
  return stored ? ok(await stored.text(), stored.etag) : fail(404, 'notFound');
}

async function putRecovery(bucket: RelayBucket, lookupId: string, request: Request) {
  const text = await bodyOf(request, MAX_RECOVERY_BYTES);
  if (text === null) return fail(413, 'tooLarge');
  const vaultId = request.headers.get('X-Vault-Id');
  if (!isId(vaultId)) return fail(400, 'invalid');
  const refused = await ownerOf(bucket, vaultId, request);
  if (refused) return refused;
  const ifMatch = request.headers.get('If-Match');
  const create = request.headers.get('If-None-Match') === '*';
  if (ifMatch === null && !create) return fail(428, 'condition');
  const key = `recovery/${lookupId}`;
  const existing = await bucket.head(key);
  let onlyIf: { etagMatches?: string; etagDoesNotMatch?: string } = CREATE_ONLY;
  if (ifMatch === null) {
    if (existing) return fail(412, 'changed');
  } else {
    if (!existing) return fail(404, 'notFound');
    if (existing.customMetadata?.vaultId !== vaultId) return fail(403, 'owner');
    if (etagOf(ifMatch) !== existing.etag) return fail(412, 'changed');
    onlyIf = { etagMatches: existing.etag };
  }
  const written = await bucket.put(key, text, { onlyIf, customMetadata: { vaultId } });
  return written ? ok('{}', written.etag) : fail(412, 'changed');
}

async function deleteRecovery(bucket: RelayBucket, lookupId: string, request: Request) {
  const key = `recovery/${lookupId}`;
  const existing = await bucket.head(key);
  if (!existing) return fail(404, 'notFound');
  const refused = await ownerOf(bucket, existing.customMetadata?.vaultId ?? '', request);
  if (refused) return refused;
  await bucket.delete(key);
  return noContent();
}

type Route = (bucket: RelayBucket, id: string, request: Request, now: Date) => Promise<Response>;

const postStep =
  (step: InviteStep): Route =>
  (bucket, id, request, now) =>
    postInvite(bucket, id, request, now, step);

const ROUTES: Record<string, Record<string, Route>> = {
  vaults: {
    GET: (bucket, id, request) => getVault(bucket, id, request),
    PUT: putVault,
    DELETE: (bucket, id, request) => deleteVault(bucket, id, request),
  },
  recovery: {
    GET: (bucket, id) => getRecovery(bucket, id),
    PUT: (bucket, id, request) => putRecovery(bucket, id, request),
    DELETE: (bucket, id, request) => deleteRecovery(bucket, id, request),
  },
  invites: { GET: getInvite, PUT: putInvite, DELETE: deleteInvite },
  ...Object.fromEntries(INVITE_STEPS.map(step => [`invites/${step}`, { POST: postStep(step) }])),
};

/** Answers one request to the relay. */
export async function handleRelay(
  request: Request,
  env: RelayEnv,
  now: Date = new Date()
): Promise<Response> {
  const url = new URL(request.url);
  if (url.hostname !== (env.RELAY_HOST ?? DEFAULT_RELAY_HOST)) return fail(403, 'host');
  const refusal = await accessRefusal(request, env, now);
  if (refusal === 'config') return fail(503, 'access');
  if (refusal === 'token') return fail(401, 'access');
  const bucket = env.VAULTS;
  if (!bucket) return fail(503, 'unavailable');
  const match = /^\/api\/(vaults|recovery|invites)\/([^/]+)(\/[^/]+)?$/.exec(url.pathname);
  const routes = match ? ROUTES[`${match[1]}${match[3] ?? ''}`] : undefined;
  if (!match || !routes) return fail(404, 'notFound');
  if (!Object.hasOwn(routes, request.method)) return fail(405, 'method');
  const id = match[2] as string;
  if (!isId(id)) return fail(400, 'invalid');
  return (routes[request.method] as Route)(bucket, id, request, now);
}
