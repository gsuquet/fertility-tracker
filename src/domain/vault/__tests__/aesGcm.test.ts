import { describe, expect, it } from 'vitest';
import { IV_BYTES, hkdfKey, importAesKey, openBytes, sealBytes } from '../aesGcm';
import { fromBase64Url, randomBytes, toBase64Url, utf8 } from '../bytes';

const DATA = utf8('context');
const textOf = (bytes: Uint8Array | null) => bytes && new TextDecoder().decode(bytes);

describe('sealBytes and openBytes', () => {
  it('opens the bytes only with the same key and the same additional data', async () => {
    const key = await importAesKey(randomBytes(32));
    const sealed = await sealBytes(key, utf8('secret'), DATA);
    expect(textOf(await openBytes(key, sealed, DATA))).toBe('secret');
    expect(await openBytes(key, sealed, utf8('other'))).toBeNull();
    expect(await openBytes(await importAesKey(randomBytes(32)), sealed, DATA)).toBeNull();
  });

  it('uses a new IV for each call', async () => {
    const key = await importAesKey(randomBytes(32));
    const ivs = await Promise.all(
      Array.from({ length: 20 }, async () => (await sealBytes(key, utf8('same'), DATA)).iv)
    );
    expect(new Set(ivs).size).toBe(20);
    for (const iv of ivs) expect(fromBase64Url(iv)).toHaveLength(IV_BYTES);
  });

  it('refuses an IV of a different length, even one that AES-GCM can use', async () => {
    const key = await importAesKey(randomBytes(32));
    const iv = randomBytes(16);
    const params = { name: 'AES-GCM', iv, additionalData: DATA };
    const data = new Uint8Array(await crypto.subtle.encrypt(params, key, utf8('secret')));
    const sealed = { iv: toBase64Url(iv), data: toBase64Url(data) };
    expect(await openBytes(key, sealed, DATA)).toBeNull();
  });

  it('refuses a text that is not base64url', async () => {
    const key = await importAesKey(randomBytes(32));
    const { iv, data } = await sealBytes(key, utf8('secret'), DATA);
    expect(await openBytes(key, { iv: '%', data }, DATA)).toBeNull();
    expect(await openBytes(key, { iv, data: undefined }, DATA)).toBeNull();
  });
});

describe('hkdfKey', () => {
  it('gives a different key for a different secret, salt or info', async () => {
    const secret = randomBytes(32);
    const [salt, info] = [utf8('salt'), utf8('info')];
    const sealed = await sealBytes(await hkdfKey(secret, salt, info), utf8('secret'), DATA);
    const open = async (key: Promise<CryptoKey>) => openBytes(await key, sealed, DATA);
    expect(textOf(await open(hkdfKey(secret, salt, info)))).toBe('secret');
    expect(await open(hkdfKey(randomBytes(32), salt, info))).toBeNull();
    expect(await open(hkdfKey(secret, utf8('other'), info))).toBeNull();
    expect(await open(hkdfKey(secret, salt, utf8('other')))).toBeNull();
  });
});
