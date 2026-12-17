/** Erase this device: every trace of the app in the browser storage of this device. */
import { KEPT_INVITE_KEY } from './signIn';
import { removeStorage } from './storage';
import * as storageKeys from './storageKeys';

/** The database of the sync keys (src/sync/keyStore.ts), which the main bundle does not load. */
const SYNC_DATABASE = 'fertility-tracker-sync';

const deleteDatabase = (factory: IDBFactory | undefined) =>
  new Promise<void>(resolve => {
    try {
      const request = (factory as IDBFactory).deleteDatabase(SYNC_DATABASE);
      // A blocked delete finishes when the other tabs close their connection
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });

/**
 * Deletes each key of the app, the kept invitation of a sign-in and the sync keys. Another device
 * of the sync keeps this device in its list until it removes it.
 */
export async function eraseDevice(
  factory: IDBFactory | undefined = globalThis.indexedDB
): Promise<void> {
  for (const key of Object.values(storageKeys)) removeStorage(key);
  try {
    sessionStorage.removeItem(KEPT_INVITE_KEY);
  } catch {
    // Without the session storage, there is no kept invitation
  }
  await deleteDatabase(factory);
}
