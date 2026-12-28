import { STORAGE_HAPTICS_OFF_KEY } from './storageKeys';
import { storedChoice } from './storedChoice';

/** The kind of a vibration: `light` for a tap, `success` for a save. */
export type HapticKind = 'light' | 'success';

/** The length of each vibration, in milliseconds. Keep them short: a tap, not an alert. */
export const HAPTIC_PATTERNS: Record<HapticKind, number> = { light: 10, success: 15 };

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** True when the browser has the Vibration API. Safari on iOS does not have it. */
export const isHapticsSupported = (): boolean => typeof navigator.vibrate === 'function';

const off = storedChoice(STORAGE_HAPTICS_OFF_KEY);

/** True while the user has the vibrations on. They are on by default. */
export const isHapticsEnabled = () => !off.get();
export const setHapticsEnabled = (on: boolean): void => off.set(!on);
export const subscribeToHaptics = off.subscribe;

/**
 * Gives a short vibration. Does nothing without the Vibration API, when the user turned the
 * vibrations off, or when the user prefers reduced motion.
 */
export const haptic = (kind: HapticKind): void => {
  if (!isHapticsSupported() || !isHapticsEnabled()) return;
  if (window.matchMedia(REDUCED_MOTION_QUERY).matches) return;
  try {
    navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    // A vibration is only a signal: a refused call changes nothing
  }
};
