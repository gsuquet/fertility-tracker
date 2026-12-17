import { flush } from 'solid-js';

/** `forward` goes to a page on the right, `back` to a page on the left. */
export type TransitionDirection = 'forward' | 'back';

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The newest transition. Only it removes the direction when it ends. */
let current: ViewTransition | null = null;

/**
 * Runs `update` in a view transition, so the browser slides from the old page to the new one.
 * The direction goes on the root element for the CSS. Without the API, or with reduced motion,
 * `update` runs at once.
 */
export function runViewTransition(update: () => void, direction: TransitionDirection) {
  if (typeof document.startViewTransition !== 'function' || reducedMotion()) {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.pageTransition = direction;
  // The browser captures the old page first, then the new one once Solid has drawn it
  const transition = document.startViewTransition(() => {
    update();
    flush();
  });
  current = transition;
  const end = () => {
    if (current !== transition) return;
    current = null;
    delete root.dataset.pageTransition;
  };
  // A skipped transition, for example in a hidden tab, rejects `ready`: that is not an error
  transition.ready.catch(() => undefined);
  transition.finished.then(end, end);
}
