import {
  MIN_PASSCODE_LENGTH,
  createLock,
  isSealed,
  openValue,
  parseLockRecord,
  sealValue,
  unlock,
} from '../appLock';

const PASSCODE = '482913';

describe('appLock', () => {
  it('asks for a passcode of at least 6 characters', () => {
    expect(MIN_PASSCODE_LENGTH).toBe(6);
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
});
