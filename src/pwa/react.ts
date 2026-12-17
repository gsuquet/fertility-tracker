import { useEffect, useSyncExternalStore } from 'react';
import type { Observation } from '../types/crms';
import { getTodayStr } from '../utils/dateUtils';
import { isBadgeEnabled, showsBadge, subscribeToBadge, updateAppBadge } from './appBadge';
import { getInstallMode, subscribeToInstall } from './installPrompt';
import type { InstallMode } from './installPrompt';
import { isUpdateReady, subscribeToUpdate } from './registerServiceWorker';
import { isHapticsEnabled, subscribeToHaptics } from '../utils/haptics';

/** True while the user has the vibrations on. */
export const useHapticsEnabled = (): boolean =>
  useSyncExternalStore(subscribeToHaptics, isHapticsEnabled);

/** True when a new version is installed and waits for **Reload**. */
export const useUpdateReady = (): boolean => useSyncExternalStore(subscribeToUpdate, isUpdateReady);

export const useInstallMode = (): InstallMode =>
  useSyncExternalStore(subscribeToInstall, getInstallMode);

/** True while the user has the badge on. It is off by default. */
export const useBadgeEnabled = (): boolean =>
  useSyncExternalStore(subscribeToBadge, isBadgeEnabled);

/** How often the app looks for a new date, in milliseconds. */
const DATE_CHECK_INTERVAL = 60_000;

/**
 * Keeps the dot on the app icon up to date while the badge is on: at the start, after each change
 * of the observations, when the date changes and when the app shows again. Removes the dot when
 * it is off.
 */
export function useAppBadge(observations: readonly Observation[]): void {
  const enabled = useBadgeEnabled();
  useEffect(() => {
    if (!enabled) {
      updateAppBadge(false);
      return;
    }
    let day = getTodayStr();
    const update = () => {
      day = getTodayStr();
      updateAppBadge(showsBadge(observations, day));
    };
    update();
    // A check each minute, not a timer to midnight: a timer of the browser stops while the
    // computer sleeps, and the time zone can change
    const timer = setInterval(() => {
      if (getTodayStr() !== day) update();
    }, DATE_CHECK_INTERVAL);
    const onVisible = () => {
      if (document.visibilityState === 'visible') update();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, observations]);
}
