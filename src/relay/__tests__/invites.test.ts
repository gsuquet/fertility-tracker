import { describe, expect, it } from 'vitest';
import { randomBytes, sha256, toBase64Url, utf8 } from '../../domain/vault/bytes';
import { newSigningChain } from '../../domain/vault/signingChain';
import { sealVault } from '../../domain/vault/vaultObject';
import type { Member } from '../../domain/vault/vaultObject';
import { createMemoryBucket } from '../../test/memoryBucket';
import { DEFAULT_RELAY_HOST, handleRelay } from '../handler';
import { INVITE_LIFETIME_MS, MAX_MESSAGE_BYTES } from '../invites';
import { refused, errorOf } from '../../test/refused';

const OWNER = 'owner-token';
const READER = 'reader-token';
const JOINER = 'joiner-token';
const START = new Date('2026-11-04T10:00:00Z');

const newId = (length = 16) => toBase64Url(randomBytes(length));
const hashOf = async (token: string) => toBase64Url(await sha256(utf8(token)));

const memberWith = async (token: string, role: Member['role']): Promise<Member> => ({
  id: newId(8),
  role,
  publicKey: newId(65),
  tokenHash: await hashOf(token),
  dataKey: { epk: newId(65), iv: newId(12), data: newId(48) },
});

const setup = async () => {
  const { bucket, objects } = createMemoryBucket();
  let now = START;
  const send = (path: string, init: RequestInit & { token?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
    return handleRelay(
      new Request(`https://${DEFAULT_RELAY_HOST}${path}`, { ...init, headers }),
      { VAULTS: bucket, ACCESS_CHECK: 'off' },
      now
    );
  };
  const vaultId = newId();
  const signing = await newSigningChain();
  const dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
  ]);
  const vault = await sealVault({
    vaultId,
    keyId: newId(8),
    counter: 1,
    keyring: [await memberWith(OWNER, 'owner'), await memberWith(READER, 'reader')],
    signingChain: signing.chain,
    earlierKeys: [],
    days: [],
    dataKey,
    signingKey: signing.privateKey,
  });
  objects.set(`vaults/${vaultId}`, { value: vault, etag: 'v1', customMetadata: {} });
  const inviteId = newId();
  const path = `/api/invites/${inviteId}`;
  const create = () =>
    send(path, { method: 'PUT', token: OWNER, headers: { 'X-Vault-Id': vaultId } });
  const post = (step: string, body: unknown, token?: string) =>
    send(`${path}/${step}`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
      ...(token ? { token } : {}),
    });
  const request = { publicKey: 'AA', tokenHash: await hashOf(JOINER), nonceHash: 'AA', mac: 'AA' };
  return {
    bucket,
    objects,
    send,
    vaultId,
    inviteId,
    path,
    create,
    post,
    request,
    setNow: (date: Date) => {
      now = date;
    },
  };
};

describe('relay: invite routes', () => {
  it('passes the four messages in order between the new device and the owner', async () => {
    const { create, post, send, path, objects, inviteId, vaultId, request } = await setup();
    const created = await create();
    expect(created.status).toBe(200);
    expect(objects.get(`invites/${inviteId}`)?.customMetadata).toEqual({
      vaultId,
      created: String(START.getTime()),
    });
    expect((await post('request', request)).status).toBe(200);
    expect((await post('offer', { nonce: 'B' }, OWNER)).status).toBe(200);
    expect((await post('reveal', { nonce: 'C' }, JOINER)).status).toBe(200);
    expect((await post('answer', { content: 'D' }, OWNER)).status).toBe(200);
    for (const token of [OWNER, JOINER]) {
      const read = await send(path, { token });
      expect(read.status).toBe(200);
      expect(read.headers.get('Cache-Control')).toBe('no-store');
      expect(await read.json()).toEqual({
        request,
        offer: { nonce: 'B' },
        reveal: { nonce: 'C' },
        answer: { content: 'D' },
      });
    }
    // The metadata stays after each message
    expect(objects.get(`invites/${inviteId}`)?.customMetadata?.vaultId).toBe(vaultId);
    expect((await send(path, { method: 'DELETE', token: JOINER })).status).toBe(204);
    await refused(await send(path, { token: OWNER }), 404, 'notFound');
  });

  it('refuses a new invitation without a vault id, an owner token, or with an id in use', async () => {
    const { send, path, create, vaultId } = await setup();
    const put = (headers: Record<string, string>, token?: string) =>
      send(path, { method: 'PUT', headers, ...(token ? { token } : {}) });
    await refused(await put({}, OWNER), 400, 'invalid');
    await refused(await put({ 'X-Vault-Id': vaultId }), 401, 'token');
    await refused(await put({ 'X-Vault-Id': vaultId }, READER), 403, 'owner');
    expect((await create()).status).toBe(200);
    await refused(await create(), 412, 'changed');
  });

  it('answers 412 when a different write occurs during the creation or a message', async () => {
    const { bucket, create, post, request } = await setup();
    const put = bucket.put.bind(bucket);
    const race = () => {
      bucket.put = async (key, value, options) => {
        await put(key, '{}', { customMetadata: options?.customMetadata ?? {} });
        return put(key, value, options);
      };
    };
    race();
    await refused(await create(), 412, 'changed');
    bucket.put = put;
    race();
    await refused(await post('request', request), 412, 'changed');
  });

  it('refuses a message that is too large, not an object, or for an invitation that does not exist', async () => {
    const { create, post, request } = await setup();
    await refused(await post('request', request), 404, 'notFound');
    await create();
    await refused(await post('request', 'x'.repeat(MAX_MESSAGE_BYTES + 1)), 413, 'tooLarge');
    for (const body of ['not json', '[]', 'null'])
      await refused(await post('request', body), 400, 'invalid');
    for (const tokenHash of [undefined, 'AA', newId(31), 7])
      await refused(await post('request', { ...request, tokenHash }), 400, 'invalid');
  });

  it('accepts each message only from its sender, in order and one time', async () => {
    const { create, post, request } = await setup();
    await create();
    await refused(await post('offer', {}, OWNER), 409, 'step');
    expect((await post('request', request)).status).toBe(200);
    await refused(await post('request', request), 409, 'step');
    await refused(await post('reveal', {}, JOINER), 409, 'step');
    await refused(await post('offer', {}), 401, 'token');
    await refused(await post('offer', {}, JOINER), 401, 'token');
    await refused(await post('offer', {}, READER), 403, 'owner');
    expect((await post('offer', {}, OWNER)).status).toBe(200);
    await refused(await post('answer', {}, OWNER), 409, 'step');
    await refused(await post('reveal', {}, OWNER), 401, 'token');
    await refused(await post('reveal', {}), 401, 'token');
    expect((await post('reveal', {}, JOINER)).status).toBe(200);
    await refused(await post('answer', {}, JOINER), 401, 'token');
    expect((await post('answer', {}, OWNER)).status).toBe(200);
    await refused(await post('answer', {}, OWNER), 409, 'step');
  });

  it('gives the messages only to the new device and the owners', async () => {
    const { create, post, send, path, request } = await setup();
    await create();
    // Before the join request, only an owner can read
    await refused(await send(path, { token: JOINER }), 401, 'token');
    await post('request', request);
    await refused(await send(path), 401, 'token');
    await refused(await send(path, { token: 'other' }), 401, 'token');
    await refused(await send(path, { token: READER }), 403, 'owner');
    await refused(await send(path, { method: 'DELETE', token: READER }), 403, 'owner');
    expect((await send(path, { method: 'DELETE', token: OWNER })).status).toBe(204);
    await refused(await send(path, { method: 'DELETE', token: OWNER }), 404, 'notFound');
  });

  it('stops an invitation after 24 hours', async () => {
    const { create, post, send, path, request, setNow } = await setup();
    await create();
    setNow(new Date(START.getTime() + INVITE_LIFETIME_MS));
    expect((await post('request', request)).status).toBe(200);
    setNow(new Date(START.getTime() + INVITE_LIFETIME_MS + 1));
    await refused(await send(path, { token: OWNER }), 404, 'notFound');
    // A clock before the creation time is not valid either
    setNow(new Date(START.getTime() - 1));
    expect((await send(path, { token: OWNER })).status).toBe(404);
  });

  it('refuses a stored invitation with metadata or messages that are not valid', async () => {
    const { objects, send, path, inviteId, vaultId } = await setup();
    const created = String(START.getTime());
    for (const [value, customMetadata] of [
      ['{}', {}],
      ['{}', { vaultId }],
      ['{}', { vaultId: 'x', created }],
      ['{}', { vaultId, created: 'x' }],
      ['[]', { vaultId, created }],
      ['not json', { vaultId, created }],
    ] as const) {
      objects.set(`invites/${inviteId}`, { value, etag: 'e', customMetadata });
      expect((await send(path, { token: OWNER })).status).toBe(404);
    }
    // An object without metadata, like an object that R2 gives without customMetadata
    objects.set(`invites/${inviteId}`, { value: '{}', etag: 'e', customMetadata: {} });
    expect((await send(path, { token: OWNER })).status).toBe(404);
  });

  it('answers 404 for an unknown message and 405 for a wrong method', async () => {
    const { send, path } = await setup();
    await refused(await send(`${path}/other`, { method: 'POST' }), 404, 'notFound');
    expect(await errorOf(await send(`/api/vaults/${newId()}/request`, { method: 'POST' }))).toEqual(
      { status: 404, error: 'notFound' }
    );
    await refused(await send(`${path}/request`), 405, 'method');
    await refused(await send(path, { method: 'POST' }), 405, 'method');
    await refused(await send(path, { method: 'toString' }), 405, 'method');
  });
});
