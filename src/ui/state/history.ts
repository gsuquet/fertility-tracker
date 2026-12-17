import { createEffect, flush, onSettled, untrack } from 'solid-js';
import { parseTabHash } from './nav';
import type { Nav } from './nav';

/**
 * Back (the button or gesture of the device, or of the browser) closes the top layer, then goes
 * to the previous page. Each open layer and each page change has one history entry. This is the
 * only module that adds history entries or goes back.
 */

const DEPTH_KEY = 'ftLayerDepth';

let layers: { close: () => void }[] = [];
let nav: Nav | null = null;
/** True between a `history.go()` of this module and its `popstate`. */
let traversing = false;
let scheduled = false;

const depthOf = (state: unknown): number => {
  const depth = (state as Record<string, unknown> | null)?.[DEPTH_KEY];
  return typeof depth === 'number' ? depth : 0;
};

/** Makes the history entries match the page and the open layers. */
const sync = () => {
  scheduled = false;
  if (traversing || !nav) return;
  const tab = untrack(nav.tab);
  const depth = depthOf(window.history.state);
  const samePage = parseTabHash(window.location.hash) === tab;
  // An entry of a closed layer, or of the layers of another page: go back to an entry to keep
  const keep = samePage ? Math.min(depth, layers.length) : 0;
  if (keep < depth) {
    traversing = true;
    window.history.go(keep - depth);
    return;
  }
  if (!samePage) window.history.pushState({ [DEPTH_KEY]: 0 }, '', `#${tab}`);
  for (let next = depthOf(window.history.state) + 1; next <= layers.length; next++) {
    window.history.pushState({ [DEPTH_KEY]: next }, '');
  }
};

// After all the changes of one update, so that a layer that replaces another adds no entry
const scheduleSync = () => {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(sync);
};

const onPopState = (event: PopStateEvent) => {
  if (traversing) {
    traversing = false;
    scheduleSync();
    return;
  }
  const open = nav as Nav;
  const tab = parseTabHash(window.location.hash);
  // A swipe Back of Safari already shows the previous page: no second animation
  const { hasUAVisualTransition } = event as PopStateEvent & { hasUAVisualTransition?: boolean };
  if (tab !== untrack(open.tab)) open.go(tab, !hasUAVisualTransition);
  // Back closes each layer above the new entry, the top one first. A layer that stays open, for
  // example one that asks first, gets its entry again.
  for (const layer of layers.slice(depthOf(event.state)).reverse()) layer.close();
  flush();
  scheduleSync();
};

const onHashChange = () => {
  if (traversing) return;
  (nav as Nav).go(parseTabHash(window.location.hash));
  scheduleSync();
};

/** Adds a history entry while the component lives. Back then calls `close`. */
export function useLayer(close: () => void) {
  onSettled(() => {
    const layer = { close };
    layers = [...layers, layer];
    scheduleSync();
    return () => {
      layers = layers.filter(other => other !== layer);
      scheduleSync();
    };
  });
}

/** The page in the hash of the address, and Back. Use it once, in the shell. */
export function useHistory(app: Nav) {
  // A reload with layers open: go back to the entry of the page, so that Back finds no old layer
  const depth = depthOf(window.history.state);
  if (depth > 0 && depth < window.history.length) {
    traversing = true;
    window.history.go(-depth);
  } else {
    window.history.replaceState({ [DEPTH_KEY]: 0 }, '');
  }
  onSettled(() => {
    nav = app;
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      nav = null;
      traversing = false;
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onHashChange);
    };
  });
  createEffect(
    () => app.tab(),
    () => scheduleSync()
  );
}
