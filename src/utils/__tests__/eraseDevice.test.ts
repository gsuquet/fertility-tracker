import { eraseDevice } from '../eraseDevice';
import { KEPT_INVITE_KEY } from '../signIn';
import * as keys from '../storageKeys';

const deletion = (outcome: 'success' | 'error' | 'blocked') => {
  const deleted: string[] = [];
  const factory = {
    deleteDatabase(name: string) {
      deleted.push(name);
      const request = {} as Record<string, (() => void) | null>;
      queueMicrotask(() => request[`on${outcome}`]?.());
      return request as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
  return { factory, deleted };
};

describe('eraseDevice', () => {
  afterEach(() => vi.restoreAllMocks());

  it('deletes each key of the app, its session key and its sync database', async () => {
    for (const key of Object.values(keys)) localStorage.setItem(key, 'x');
    localStorage.setItem('other_app', 'kept');
    sessionStorage.setItem(KEPT_INVITE_KEY, '#invite=x');
    sessionStorage.setItem('other_app', 'kept');
    const { factory, deleted } = deletion('success');
    await eraseDevice(factory);
    for (const key of Object.values(keys)) expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem('other_app')).toBe('kept');
    expect(sessionStorage.getItem(KEPT_INVITE_KEY)).toBeNull();
    expect(sessionStorage.getItem('other_app')).toBe('kept');
    expect(deleted).toEqual(['fertility-tracker-sync']);
    sessionStorage.clear();
  });

  it('finishes when the browser refuses or delays the database delete', async () => {
    await eraseDevice(deletion('error').factory);
    await eraseDevice(deletion('blocked').factory);
    await eraseDevice(undefined);
    const throwing = {
      deleteDatabase: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    } as unknown as IDBFactory;
    await expect(eraseDevice(throwing)).resolves.toBeUndefined();
  });

  it('finishes when the browser blocks the session storage', async () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    await expect(eraseDevice(deletion('success').factory)).resolves.toBeUndefined();
  });
});
