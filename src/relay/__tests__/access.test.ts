import { toBase64Url, utf8 } from '../../domain/vault/bytes';
import { CERTS_LIFETIME_MS, accessRefusal, forgetAccessKeys } from '../access';
import type { AccessFetch } from '../access';

const DOMAIN = 'example.cloudflareaccess.com';
const AUD = 'aud-tag-of-the-relay';
const ENV = { ACCESS_TEAM_DOMAIN: DOMAIN, ACCESS_AUD: AUD };
const NOW = new Date('2026-12-17T12:00:00Z');
const SECONDS = NOW.getTime() / 1000;
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

const newPair = () =>
  crypto.subtle.generateKey(
    { ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['sign', 'verify']
  ) as Promise<CryptoKeyPair>;

const part = (value: unknown) => toBase64Url(utf8(JSON.stringify(value)));

const tokenOf = async (
  pair: CryptoKeyPair,
  claims: Record<string, unknown> = {},
  header: Record<string, unknown> = { alg: 'RS256', kid: 'k1' }
) => {
  const signed = `${part(header)}.${part({
    iss: `https://${DOMAIN}`,
    aud: [AUD],
    exp: SECONDS + 60,
    nbf: SECONDS - 60,
    ...claims,
  })}`;
  const signature = await crypto.subtle.sign(RS256, pair.privateKey, utf8(signed));
  return `${signed}.${toBase64Url(new Uint8Array(signature))}`;
};

const requestWith = (token?: string) =>
  new Request('https://fertility-tracker.gsuquet.com/api/vaults/x', {
    headers: token === undefined ? {} : { 'Cf-Access-Jwt-Assertion': token },
  });

const certsOf = async (entries: [string, CryptoKeyPair][]): Promise<AccessFetch> => {
  const keys = await Promise.all(
    entries.map(async ([kid, pair]) => ({
      kid,
      ...(await crypto.subtle.exportKey('jwk', pair.publicKey)),
    }))
  );
  return vi.fn(async () =>
    Response.json({ keys: [{ kty: 'EC', kid: 'ec' }, { kty: 'RSA' }, ...keys] })
  );
};

describe('accessRefusal', () => {
  let pair: CryptoKeyPair;
  let other: CryptoKeyPair;
  beforeAll(async () => {
    [pair, other] = await Promise.all([newPair(), newPair()]);
  });
  afterEach(() => forgetAccessKeys());

  it('accepts a valid token, and keeps the keys for an hour', async () => {
    const fetcher = await certsOf([['k1', pair]]);
    const token = await tokenOf(pair);
    expect(await accessRefusal(requestWith(token), ENV, NOW, fetcher)).toBeNull();
    expect(fetcher).toHaveBeenCalledWith(`https://${DOMAIN}/cdn-cgi/access/certs`);
    expect(
      await accessRefusal(
        requestWith(await tokenOf(pair, { aud: AUD, nbf: undefined })),
        ENV,
        NOW,
        fetcher
      )
    ).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    const later = new Date(NOW.getTime() + CERTS_LIFETIME_MS);
    await accessRefusal(
      requestWith(await tokenOf(pair, { exp: SECONDS + 7200 })),
      ENV,
      later,
      fetcher
    );
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('loads the keys again for an unknown key id, once', async () => {
    const first = await certsOf([['k1', pair]]);
    await accessRefusal(requestWith(await tokenOf(pair)), ENV, NOW, first);
    const rotated = await certsOf([
      ['k1', pair],
      ['k2', other],
    ]);
    const token = await tokenOf(other, {}, { alg: 'RS256', kid: 'k2' });
    expect(await accessRefusal(requestWith(token), ENV, NOW, rotated)).toBeNull();
    const unknown = await tokenOf(other, {}, { alg: 'RS256', kid: 'k3' });
    expect(await accessRefusal(requestWith(unknown), ENV, NOW, rotated)).toBe('token');
  });

  it('refuses a token that Access did not sign for this relay', async () => {
    const fetcher = await certsOf([['k1', pair]]);
    const refused = async (token: string | undefined) =>
      expect(await accessRefusal(requestWith(token), ENV, NOW, fetcher)).toBe('token');
    await refused(undefined);
    await refused('a.b');
    await refused('!.!.!');
    await refused(`${part([])}.${part({})}.AAAA`);
    await refused(await tokenOf(pair, {}, { alg: 'none', kid: 'k1' }));
    await refused(await tokenOf(pair, {}, { alg: 'RS256' }));
    await refused(await tokenOf(pair, { iss: 'https://other.cloudflareaccess.com' }));
    await refused(await tokenOf(pair, { aud: ['other'] }));
    await refused(await tokenOf(pair, { exp: SECONDS - 1 }));
    await refused(await tokenOf(pair, { exp: 'never' }));
    await refused(await tokenOf(pair, { nbf: SECONDS + 60 }));
    await refused(await tokenOf(pair, { nbf: 'now' }));
    // Signed by another key with the same key id
    await refused(await tokenOf(other));
  });

  it('refuses when Access does not give its keys', async () => {
    const failing: AccessFetch = async () => new Response('down', { status: 502 });
    expect(await accessRefusal(requestWith(await tokenOf(pair)), ENV, NOW, failing)).toBe('token');
    const empty: AccessFetch = async () => Response.json({});
    expect(await accessRefusal(requestWith(await tokenOf(pair)), ENV, NOW, empty)).toBe('token');
  });

  it('refuses each request without the Access settings, unless the check is off', async () => {
    const token = await tokenOf(pair);
    expect(await accessRefusal(requestWith(token), {}, NOW)).toBe('config');
    expect(await accessRefusal(requestWith(token), { ...ENV, ACCESS_AUD: '' }, NOW)).toBe('config');
    expect(
      await accessRefusal(
        requestWith(token),
        { ...ENV, ACCESS_TEAM_DOMAIN: 'evil.example.com' },
        NOW
      )
    ).toBe('config');
    expect(await accessRefusal(requestWith(), { ACCESS_CHECK: 'off' }, NOW)).toBeNull();
  });

  it('fetches the keys with the global fetch by default', async () => {
    const fetcher = await certsOf([['k1', pair]]);
    vi.stubGlobal('fetch', fetcher);
    expect(await accessRefusal(requestWith(await tokenOf(pair)), ENV, NOW)).toBeNull();
    vi.unstubAllGlobals();
  });
});
