import { createEffect, createSignal, onSettled } from 'solid-js';
import type { ShortcutId } from '../../domain/keyboardShortcuts';
import { isShortcutBlocked, shortcutFor } from '../../domain/keyboardShortcuts';
import { isBadgeEnabled, showsBadge, subscribeToBadge, updateAppBadge } from '../../pwa/appBadge';
import { getInstallMode, subscribeToInstall } from '../../pwa/installPrompt';
import { isUpdateReady, subscribeToUpdate } from '../../pwa/registerServiceWorker';
import type { Observation } from '../../types/crms';
import { getTodayStr } from '../../utils/dateUtils';
import { isHapticsEnabled, subscribeToHaptics } from '../../utils/haptics';
import { readStorage, writeStorage } from '../../utils/storage';
import { STORAGE_SHORTCUTS_OFF_KEY } from '../../utils/storageKeys';

/** A value of a module outside Solid, kept up to date while the component lives. */
function external<T>(subscribe: (listener: () => void) => () => void, get: () => T) {
  const [box, setBox] = createSignal({ value: get() });
  onSettled(() => subscribe(() => setBox({ value: get() })));
  return () => box().value;
}

export const useUpdateReady = () => external(subscribeToUpdate, isUpdateReady);
export const useInstallMode = () => external(subscribeToInstall, getInstallMode);
export const useBadgeOn = () => external(subscribeToBadge, isBadgeEnabled);
export const useHapticsOn = () => external(subscribeToHaptics, isHapticsEnabled);

// The shortcuts choice, in memory too for a browser that cannot save it
let memoryOff: boolean | null = null;
const [shortcutsVersion, setShortcutsVersion] = createSignal(0);

/** True while the keyboard shortcuts are on. They are on by default (WCAG 2.1.4). */
export const shortcutsOn = () => {
  shortcutsVersion();
  return !(memoryOff ?? readStorage(STORAGE_SHORTCUTS_OFF_KEY) === 'true');
};

export function setShortcutsOn(on: boolean) {
  memoryOff = writeStorage(STORAGE_SHORTCUTS_OFF_KEY, String(!on)) ? null : !on;
  setShortcutsVersion(v => v + 1);
}

/** Runs the action of a shortcut key while the shortcuts are on. */
export function useShortcuts(actions: Record<ShortcutId, () => void>) {
  onSettled(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !shortcutsOn()) return;
      const id = shortcutFor(event);
      if (!id || isShortcutBlocked(id, event.target)) return;
      event.preventDefault();
      actions[id]();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });
}

/** How often the app looks for a new date: a timer to midnight stops while the device sleeps. */
const DATE_CHECK_MS = 60_000;

/** The date of today, also after midnight in an open app. */
export function useToday() {
  const [day, setDay] = createSignal(getTodayStr());
  onSettled(() => {
    const check = () => setDay(getTodayStr());
    const timer = setInterval(check, DATE_CHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  });
  return day;
}

/** Keeps the dot on the app icon while the badge is on and today has no observation. */
export function useAppBadge(observations: () => readonly Observation[]) {
  const on = useBadgeOn();
  const day = useToday();
  createEffect(
    () => on() && showsBadge(observations(), day()),
    show => updateAppBadge(show)
  );
}
