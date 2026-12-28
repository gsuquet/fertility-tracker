import {
  MIN_PASSCODE_LENGTH,
  createLock,
  isSealed,
  openValue,
  parseLockRecord,
  passcodeProblem,
  sealValue,
  sealedLength,
  unlock,
  unlockBytes,
  unlockWithPasskey,
  withPasskey,
  withoutPasskey,
} from '../appLock';
import { randomBytes, toBase64Url } from '../vault/bytes';

const PASSCODE = '482913';

describe('appLock', () => {
  it('refuses a new passcode that is easy to guess', () => {
    expect(MIN_PASSCODE_LENGTH).toBe(12);
    expect(passcodeProblem('48291374061')).toBe('short');
    for (const simple of [
      '111111111111',
      '121212121212',
      '123451234512345',
      'passwordpassword',
      '123456789012',
      '987654321098',
      'abcdefghijklm',
    ])
      expect(passcodeProblem(simple)).toBe('simple');
    for (const good of ['482913740615', 'green river lamp'])
      expect(passcodeProblem(good)).toBeNull();
  });

  it('knows the length of a sealed value before it encrypts it', async () => {
    const { key } = await createLock(PASSCODE);
    for (const value of ['', 'a', 'ab', 'abc', 'été 🌸'])
      expect(await sealValue(key, 'name', value)).toHaveLength(sealedLength(value));
  });

  it('makes a lock that only the same passcode opens', async () => {
    const { record, key } = await createLock(PASSCODE);
    expect(record.after).toBe(5);
    expect(key.extractable).toBe(false);
    const text = JSON.stringify(record);
    const parsed = parseLockRecord(text);
    expect(parsed).toEqual(record);
    const opened = await unlock(parsed!, PASSCODE);
    expect(opened).not.toBeNull();
    expect(await unlock(parsed!, '000000')).toBeNull();
    // The values that one key sealed open with the key of the passcode
    const sealed = await sealValue(key, 'fertility_care_observations', '[{"notes":"secret"}]');
    expect(sealed).not.toContain('secret');
    expect(isSealed(sealed)).toBe(true);
    expect(await openValue(opened!, 'fertility_care_observations', sealed)).toBe(
      '[{"notes":"secret"}]'
    );
  });

  it('binds a sealed value to its storage key', async () => {
    const { key } = await createLock(PASSCODE, 1);
    const sealed = await sealValue(key, 'a', 'value');
    expect(await openValue(key, 'b', sealed)).toBeNull();
    expect(await openValue(key, 'a', 'value')).toBeNull();
    expect(await openValue(key, 'a', 'ftlock:1:short.AAAA')).toBeNull();
    expect(await openValue(key, 'a', 'ftlock:1:AAAAAAAAAAAAAAAA')).toBeNull();
    expect(isSealed(null)).toBe(false);
    expect(isSealed('[]')).toBe(false);
  });

  it('refuses a record that is not a lock record', async () => {
    const { record } = await createLock(PASSCODE, 15);
    const changed = (change: object) => parseLockRecord(JSON.stringify({ ...record, ...change }));
    expect(parseLockRecord(null)).toBeNull();
    expect(parseLockRecord('{broken')).toBeNull();
    expect(parseLockRecord('[]')).toBeNull();
    expect(changed({ lock: 2 })).toBeNull();
    expect(changed({ iterations: 1000 })).toBeNull();
    expect(changed({ iterations: 600000.5 })).toBeNull();
    expect(changed({ iterations: 7000000 })).toBeNull();
    expect(changed({ salt: 'AAAA' })).toBeNull();
    expect(changed({ iv: 'AAAA' })).toBeNull();
    expect(changed({ key: '' })).toBeNull();
    expect(changed({ key: '*' })).toBeNull();
    expect(changed({ after: 2 })).toBeNull();
    // A change of the salt makes the unlock fail, because the salt is additional data
    const other = await createLock(PASSCODE);
    expect(await unlock({ ...record, salt: other.record.salt }, PASSCODE)).toBeNull();
  });

  it('adds a passkey that unlocks the same storage key, beside the passcode', async () => {
    const { record, key } = await createLock(PASSCODE);
    expect(await unlockBytes(record, '000000')).toBeNull();
    const raw = (await unlockBytes(record, PASSCODE)) as Uint8Array<ArrayBuffer>;
    const secret = randomBytes(32).buffer;
    const passkey = {
      id: toBase64Url(randomBytes(16)),
      salt: toBase64Url(randomBytes(32)),
      secret,
    };
    const withKey = await withPasskey(record, raw, passkey);
    expect(parseLockRecord(JSON.stringify(withKey))).toEqual(withKey);
    const opened = (await unlockWithPasskey(withKey, secret)) as CryptoKey;
    const sealed = await sealValue(key, 'a', 'value');
    expect(await openValue(opened, 'a', sealed)).toBe('value');
    expect(await unlock(withKey, PASSCODE)).not.toBeNull();
    expect(await unlockWithPasskey(withKey, randomBytes(32).buffer)).toBeNull();
    expect(await unlockWithPasskey(record, secret)).toBeNull();
    expect(withoutPasskey(withKey)).toEqual(record);
    // A passkey record that is not valid makes the whole record not valid
    const changed = (change: object) =>
      parseLockRecord(JSON.stringify({ ...withKey, passkey: { ...withKey.passkey, ...change } }));
    expect(parseLockRecord(JSON.stringify({ ...withKey, passkey: 'x' }))).toBeNull();
    expect(changed({ id: '' })).toBeNull();
    expect(changed({ id: '*' })).toBeNull();
    expect(changed({ salt: 'AAAA' })).toBeNull();
    expect(changed({ iv: 'AAAA' })).toBeNull();
    expect(changed({ key: '*' })).toBeNull();
  });

  it('opens nothing when the browser cannot make the key', async () => {
    const { record } = await createLock(PASSCODE);
    const raw = (await unlockBytes(record, PASSCODE)) as Uint8Array<ArrayBuffer>;
    const secret = randomBytes(32).buffer;
    const salt = toBase64Url(randomBytes(32));
    const withKey = await withPasskey(record, raw, { id: 'AAAA', salt, secret });
    const deriveKey = vi.spyOn(crypto.subtle, 'deriveKey').mockRejectedValue(new Error('no'));
    expect(await unlock(record, PASSCODE)).toBeNull();
    expect(await unlockBytes(record, PASSCODE)).toBeNull();
    expect(await unlockWithPasskey(withKey, secret)).toBeNull();
    deriveKey.mockRestore();
    const importKey = crypto.subtle.importKey.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'importKey').mockImplementation(((...args: unknown[]) =>
      args[2] === 'AES-GCM'
        ? Promise.reject(new Error('no'))
        : importKey(...(args as Parameters<typeof importKey>))) as typeof importKey);
    expect(await unlockWithPasskey(withKey, secret)).toBeNull();
    vi.restoreAllMocks();
  });
});
