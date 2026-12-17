import { isUserObservation } from '../domain/backupReminder';
import type { Observation } from '../types/crms';

import { readStorage, writeStorage } from '../utils/storage';
import { STORAGE_BADGE_ON_KEY } from '../utils/storageKeys';
import { isInstalled, isIos } from './installPrompt';

/** True when the browser has the Badging API. */
export const isBadgeSupported = (): boolean =>
  typeof navigator.setAppBadge === 'function' && typeof navigator.clearAppBadge === 'function';

/** True when the icon must show the dot: today has no observation. Demo data does not count. */
export const showsBadge = (observations: readonly Observation[], today: string): boolean =>
  !observations.some(observation => observation.date === today && isUserObservation(observation));

/**
 * True when the badge needs the permission for notifications: in the web apps of WebKit, on iOS,
 * iPadOS and in the Dock of macOS. Chromium needs no permission.
 */
export const needsNotificationPermission = (): boolean =>
  isIos() ||
  (/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent));

/**
 * Shows or removes the dot. Does nothing without the API or outside the installed app.
 * A refused call does nothing too: the badge is only a reminder.
 */
export const updateAppBadge = (show: boolean): void => {
  if (!isBadgeSupported() || !isInstalled()) return;
  const call = show ? navigator.setAppBadge() : navigator.clearAppBadge();
  call.catch(() => {});
};

// The on/off choice. It is in memory too, for a browser that cannot save it.
let memoryOn: boolean | null = null;
const listeners = new Set<() => void>();

/** True while the user has the badge on. It is off by default. */
export const isBadgeEnabled = () => memoryOn ?? readStorage(STORAGE_BADGE_ON_KEY) === 'true';

/** Calls the listener when the badge is turned on or off. Returns the unsubscribe. */
export const subscribeToBadge = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const setEnabled = (on: boolean) => {
  memoryOn = writeStorage(STORAGE_BADGE_ON_KEY, String(on)) ? null : on;
  for (const listener of listeners) listener();
};

/** Turns the badge off. */
export const disableBadge = (): void => setEnabled(false);

/** Asks for the permission for notifications. A failed request is a refusal. */
const askPermission = async (): Promise<boolean> => {
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
};

/**
 * Turns the badge on. When the badge needs the permission for notifications, this asks for it
 * first. Gives `denied` and keeps the badge off when the user refuses.
 */
export const enableBadge = async (): Promise<'on' | 'denied'> => {
  const ask =
    needsNotificationPermission() &&
    typeof Notification !== 'undefined' &&
    Notification.permission !== 'granted';
  if (ask && !(await askPermission())) return 'denied';
  setEnabled(true);
  return 'on';
};
