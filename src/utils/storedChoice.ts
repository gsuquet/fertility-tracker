import { readStorage, writeStorage } from './storage';

/** Listeners of a value outside Solid. `subscribe()` returns the unsubscribe. */
export function createListeners() {
  const listeners = new Set<() => void>();
  return {
    notify: () => {
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** A `true` or `false` in the storage. It is in memory too, for a browser that cannot save it. */
export function storedChoice(key: string) {
  let memory: boolean | null = null;
  const { notify, subscribe } = createListeners();
  return {
    subscribe,
    get: () => memory ?? readStorage(key) === 'true',
    set: (value: boolean) => {
      memory = writeStorage(key, String(value)) ? null : value;
      notify();
    },
  };
}
