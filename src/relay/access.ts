/**
 * The check of Cloudflare Access in the relay. Access signs a JWT for each request that it lets
 * through, in the `Cf-Access-Jwt-Assertion` header. The relay checks it, so that a change of the
 * Access application cannot open the relay to anyone.
 * See https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
 */
import { fromBase64Url, utf8 } from '../domain/vault/bytes';

export interface AccessEnv {
  /** The team domain of Access, for example `example.cloudflareaccess.com`. */
  ACCESS_TEAM_DOMAIN?: string;
  /** The AUD tag of the Access application of the relay. */
  ACCESS_AUD?: string;
  /** `off` turns the check off, for `wrangler dev` without Access. Never set it in production. */
  ACCESS_CHECK?: string;
}

export type AccessFetch = (url: string) => Promise<Response>;

/** The time that the relay keeps the public keys of Access. Access rotates them every 6 weeks. */
export const CERTS_LIFETIME_MS = 3_600_000;
const TEAM_DOMAIN = /^[a-z0-9-]+\.cloudflareaccess\.com$/;
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

let certs: { domain: string; keys: Map<string, CryptoKey>; until: number } | null = null;

/** Forgets the public keys, for the tests. */
export const forgetAccessKeys = () => {
  certs = null;
};

const jsonOf = (part: string | undefined): Record<string, unknown> | null => {
  try {
    const bytes = fromBase64Url(part);
    const value: unknown = bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

async function loadKeys(domain: string, fetcher: AccessFetch, now: number) {
  const response = await fetcher(`https://${domain}/cdn-cgi/access/certs`);
  const body = (await response.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of body.keys ?? []) {
    if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string') continue;
    const publicKey: JsonWebKey = { kty: 'RSA', n: jwk.n as string, e: jwk.e as string };
    keys.set(jwk.kid, await crypto.subtle.importKey('jwk', publicKey, RS256, false, ['verify']));
  }
  certs = { domain, keys, until: now + CERTS_LIFETIME_MS };
  return keys;
}

/** The key of the id. A key that the relay does not know yet loads the keys again, once. */
async function keyOf(domain: string, kid: string, fetcher: AccessFetch, now: number) {
  const fresh = certs?.domain === domain && certs.until > now;
  const known = fresh ? certs?.keys.get(kid) : undefined;
  return known ?? (await loadKeys(domain, fetcher, now)).get(kid);
}

/**
 * Null when the request has a valid Access token for the relay, else the reason of a refusal:
 * `config` when the relay has no Access settings, `token` for a missing or wrong token.
 */
export async function accessRefusal(
  request: Request,
  env: AccessEnv,
  now: Date,
  fetcher: AccessFetch = url => fetch(url)
): Promise<'config' | 'token' | null> {
  if (env.ACCESS_CHECK === 'off') return null;
  const domain = env.ACCESS_TEAM_DOMAIN ?? '';
  const aud = env.ACCESS_AUD ?? '';
  if (!TEAM_DOMAIN.test(domain) || aud === '') return 'config';
  const parts = (request.headers.get('Cf-Access-Jwt-Assertion') ?? '').split('.');
  const [head, body, signature] = parts;
  const header = jsonOf(head);
  const claims = jsonOf(body);
  const signatureBytes = fromBase64Url(signature);
  if (parts.length !== 3 || !header || !claims || !signatureBytes) return 'token';
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return 'token';
  const seconds = now.getTime() / 1000;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const valid =
    claims.iss === `https://${domain}` &&
    audiences.includes(aud) &&
    typeof claims.exp === 'number' &&
    claims.exp > seconds &&
    (claims.nbf === undefined || (typeof claims.nbf === 'number' && claims.nbf <= seconds));
  if (!valid) return 'token';
  try {
    const key = await keyOf(domain, header.kid, fetcher, now.getTime());
    if (!key) return 'token';
    const signed = utf8(`${head}.${body}`);
    return (await crypto.subtle.verify(RS256, key, signatureBytes, signed)) ? null : 'token';
  } catch {
    // Access did not give its keys: the relay refuses until it can check the token
    return 'token';
  }
}
