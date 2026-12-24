import { vi } from 'vitest';
import * as storageKeys from '../utils/storageKeys';

/** Gives localStorage a limit: the values of the app can grow by `room` characters, no more. */
export function limitStorage(room: number) {
  const setItem = localStorage.setItem.bind(localStorage);
  const sizeOf = (key: string) => {
    const value = localStorage.getItem(key);
    return value === null ? 0 : key.length + value.length;
  };
  const used = () => Object.values(storageKeys).reduce((sum, key) => sum + sizeOf(key), 0);
  const limit = used() + room;
  return vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (used() - sizeOf(key) + key.length + value.length > limit)
      throw new DOMException('Full', 'QuotaExceededError');
    setItem(key, value);
  });
}
