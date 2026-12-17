import { useSyncExternalStore } from 'react';
import { isUpdateReady, subscribeToUpdate } from './registerServiceWorker';

/** True when a new version is installed and waits for **Reload**. */
export const useUpdateReady = (): boolean => useSyncExternalStore(subscribeToUpdate, isUpdateReady);
