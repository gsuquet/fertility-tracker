// The CPU budget of the relay. Run it with: npm run test:relay-perf (scripts/perf/vitest.config.ts)
// A Worker on the Free plan of Cloudflare gets 10 ms of CPU for each request. The budget keeps
// room for a cold isolate and a slower machine than the one of CI.
import { appendFileSync } from 'node:fs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { toBase64Url, utf8 } from '../../src/domain/vault/bytes';
import { DEFAULT_RELAY_HOST, MAX_VAULT_BYTES, handleRelay } from '../../src/relay/handler';
import type { RelayEnv } from '../../src/relay/handler';
import { createVault, vaultStoreOf } from '../../src/sync/deviceVault';
import type { DeviceRecord } from '../../src/sync/keyStore';
import { createMemoryKeyStore, createRelayHarness } from '../../src/test/relayHarness';
import { firstSyncDays } from '../../src/domain/sync/localChanges';
import type { Observation } from '../../src/types/crms';
import { addDays } from '../../src/utils/dateUtils';

const ORIGIN = `https://${DEFAULT_RELAY_HOST}`;
const WARMUP = 20;
const RUNS = 100;

/** The p95 of each route must stay below this, in milliseconds. */
const BUDGET_MS = {
  /** A vault of 9 years of days: the size that a real user reaches. */
  realistic: 5,
  /** A vault at the size limit of the relay, far above the size of 9 years of days. */
  largest: 20,
};

/** A seeded random number in [0, 1), so that each run measures the same vault. */
const seeded = (seed: number) => () => {
  seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
  return seed / 2 ** 32;
};

const WORDS =
  'slept tired stress work cramps headache travel fever spotting doctor water run yoga pain left right back pill dinner late early coffee sick cold walk heavy light better worse checked twice appointment weekend holiday mal tête ventre fatigue sommeil travail'.split(
    ' '
  );

/** Daily charting for the years: cycles of 26 to 34 days, with notes on a quarter of the days. */
function chartedDays(years: number): Observation[] {
  const random = seeded(42);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;
  const total = Math.round(years * 365.25);
  const start = addDays('2026-12-17', -(total - 1));
  const days: Observation[] = [];
  let cycleDay = 1;
  let length = 30;
  for (let index = 0; index < total; index++) {
    const date = addDays(start, index);
    const peak = length - 14;
    const day: Observation = {
      id: `obs_${date}`,
      date,
      cycleDay,
      stamp: 'DARK_GREEN',
      codeString: '',
    };
    if (cycleDay <= 4) day.bleeding = (['H', 'M', 'L', 'VL'] as const)[cycleDay - 1];
    else if (cycleDay < peak - 4 || cycleDay > peak) day.stretch = '0';
    else {
      day.stretch = cycleDay === peak ? '10' : pick(['2', '4', '6', '8'] as const);
      day.modifiers = [pick(['C', 'K', 'L'] as const)];
      day.frequency = pick(['X1', 'X2', 'X3', 'AD'] as const);
    }
    if (random() < 0.15) day.intercourse = true;
    if (random() < 0.25) {
      day.notes = Array.from({ length: 3 + Math.floor(random() * 12) }, () => pick(WORDS)).join(
        ' '
      );
    }
    days.push(day);
    cycleDay += 1;
    if (cycleDay > length) {
      cycleDay = 1;
      length = 26 + Math.floor(random() * 9);
    }
  }
  return days;
}

/** Random base64url text of this number of bytes. getRandomValues() gives at most 64 KB a call. */
const randomText = (length: number) => {
  const bytes = new Uint8Array(length);
  for (let start = 0; start < length; start += 65_536) {
    crypto.getRandomValues(bytes.subarray(start, start + 65_536));
  }
  return toBase64Url(bytes);
};

/** The text of a vault with the next counter, from the stored text. */
const nextVault = (text: string, ciphertext?: string) => {
  const object = JSON.parse(text) as { header: string; ciphertext: string };
  const header = JSON.parse(object.header) as { counter: number };
  return JSON.stringify({
    ...object,
    header: JSON.stringify({ ...header, counter: header.counter + 1 }),
    ciphertext: ciphertext ?? object.ciphertext,
  });
};

const ACCESS_DOMAIN = 'perf.cloudflareaccess.com';
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;
const jsonPart = (value: unknown) => toBase64Url(utf8(JSON.stringify(value)));

/**
 * The Access check as in production: a signed token on each request, and the keys of the team
 * domain from a fetch in memory. The relay keeps the keys, so a request measures the check only.
 */
async function withAccess(env: RelayEnv) {
  const pair = (await crypto.subtle.generateKey(
    { ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  // A new key id for each test, as Access gives at a rotation
  const kid = crypto.randomUUID();
  vi.stubGlobal('fetch', async () => Response.json({ keys: [{ ...jwk, kid }] }));
  const signed = `${jsonPart({ alg: 'RS256', kid })}.${jsonPart({
    iss: `https://${ACCESS_DOMAIN}`,
    aud: ['perf-aud'],
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}`;
  const signature = await crypto.subtle.sign(RS256, pair.privateKey, utf8(signed));
  delete env.ACCESS_CHECK;
  env.ACCESS_TEAM_DOMAIN = ACCESS_DOMAIN;
  env.ACCESS_AUD = 'perf-aud';
  return `${signed}.${toBase64Url(new Uint8Array(signature))}`;
}

/** A vault of 9 years of days, written through the real sync code. */
async function setup() {
  const harness = createRelayHarness();
  const keyStore = createMemoryKeyStore();
  await createVault(harness.relay, keyStore, 'Phone');
  const record = (await keyStore.load()) as DeviceRecord;
  const store = vaultStoreOf(harness.relay, keyStore, record);
  const read = await store.read();
  await store.write(firstSyncDays(chartedDays(9), record.memberId), read?.etag ?? null);
  const key = `vaults/${record.vaultId}`;
  return { ...harness, record, key, text: harness.objects.get(key)?.value as string };
}

const percentile = (times: number[], p: number) =>
  [...times].sort((a, b) => a - b)[Math.ceil((p / 100) * times.length) - 1] as number;

/** The p50 and the p95 of one request, with a fresh stored object before each run. */
async function measure(env: RelayEnv, request: () => Request, before: () => void) {
  const times: number[] = [];
  for (let run = 0; run < WARMUP + RUNS; run++) {
    before();
    const sent = request();
    const start = performance.now();
    const response = await handleRelay(sent, env);
    await response.text();
    const time = performance.now() - start;
    expect(response.status).toBeLessThan(400);
    if (run >= WARMUP) times.push(time);
  }
  return { p50: percentile(times, 50), p95: percentile(times, 95) };
}

const rows: string[] = [];

const report = (
  name: string,
  bytes: number,
  result: { p50: number; p95: number },
  budget: number
) => {
  const row = `| ${name} | ${Math.round(bytes / 1024)} KB | ${result.p50.toFixed(2)} | ${result.p95.toFixed(2)} | ${budget} |`;
  rows.push(row);
  console.log(row);
};

describe('relay CPU budget', () => {
  for (const size of ['realistic', 'largest'] as const) {
    it(`keeps GET and PUT of the ${size} vault under ${BUDGET_MS[size]} ms`, async () => {
      const { env, objects, record, key, text: realistic } = await setup();
      // The relay does not decode the ciphertext: random bytes give a vault at the size limit
      const room = MAX_VAULT_BYTES - realistic.length - 1024;
      const stored =
        size === 'realistic'
          ? realistic
          : nextVault(realistic, randomText(Math.floor(((room - 65_536) * 3) / 4)));
      const next =
        size === 'realistic'
          ? nextVault(stored)
          : nextVault(stored, randomText(Math.floor((room * 3) / 4)));
      const reset = () => {
        for (const name of [...objects.keys()])
          if (name.startsWith('history/')) objects.delete(name);
        objects.set(key, { value: stored, etag: 'e1', customMetadata: {} });
      };
      const url = `${ORIGIN}/api/vaults/${record.vaultId}`;
      const auth = {
        Authorization: `Bearer ${record.token}`,
        'Cf-Access-Jwt-Assertion': await withAccess(env),
      };
      const get = await measure(env, () => new Request(url, { headers: auth }), reset);
      const unchanged = await measure(
        env,
        () => new Request(url, { headers: { ...auth, 'If-None-Match': '"e1"' } }),
        reset
      );
      const put = await measure(
        env,
        () =>
          new Request(url, { method: 'PUT', body: next, headers: { ...auth, 'If-Match': '"e1"' } }),
        reset
      );
      const budget = BUDGET_MS[size];
      report(`GET, ${size}`, stored.length, get, budget);
      report(`GET 304, ${size}`, stored.length, unchanged, budget);
      report(`PUT, ${size}`, next.length, put, budget);
      for (const result of [get, unchanged, put]) expect(result.p95).toBeLessThan(budget);
    });
  }

  // The table goes to the summary of the CI job, also after a failure
  afterAll(() => {
    const summary = process.env.GITHUB_STEP_SUMMARY;
    const table = [
      '| Request | Vault | p50 ms | p95 ms | Budget ms |',
      '| --- | --- | --- | --- | --- |',
      ...rows,
    ];
    if (summary) appendFileSync(summary, `## Relay CPU budget\n\n${table.join('\n')}\n`);
  });
});
