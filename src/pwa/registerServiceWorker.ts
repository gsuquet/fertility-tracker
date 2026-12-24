import { flushStorage } from '../utils/storage';

/**
 * The message that activates a waiting worker: `SKIP_WAITING` of src/sw/serviceWorker.ts. The page
 * does not import the worker code. Else the build puts that code in a shared chunk, and sw.js, a
 * classic worker script, cannot import it.
 */
export const SKIP_WAITING_MESSAGE = 'SKIP_WAITING';

/** The page asks the browser to check for a new version at most once in this time. */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** A check from Settings that takes longer than this fails. The install can still end later. */
export const UPDATE_CHECK_TIMEOUT_MS = 30 * 1000;

/** The time of the last check for a new version: the load, an hourly check or a check from Settings. */
let lastCheck = 0;
/** The registration of the service worker, or null before or without it. */
let activeRegistration: ServiceWorkerRegistration | null = null;
/** The worker of the new version that the user can apply, or null. */
let newWorker: ServiceWorker | null = null;
/** True after Reload, so that the page reloads when the new worker takes control. */
let applying = false;
let reloaded = false;
const listeners = new Set<() => void>();

const setNewWorker = (worker: ServiceWorker | null) => {
  newWorker = worker;
  for (const listener of listeners) listener();
};

/** Calls the listener when a new version is ready or goes away. Returns the unsubscribe. */
export const subscribeToUpdate = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** True when a new version is installed and waits for **Reload**. */
export const isUpdateReady = () => newWorker !== null;

/** Keeps the new worker until a newer one replaces it (state `redundant`). */
const offerWorker = (worker: ServiceWorker) => {
  if (newWorker === worker) return;
  setNewWorker(worker);
  worker.addEventListener('statechange', () => {
    if (worker.state === 'redundant' && newWorker === worker) setNewWorker(null);
  });
};

/**
 * A worker that waits while the page has a controller is a new version. Without a controller,
 * this is the first install: the worker activates at once, so it is not an update.
 */
const watchForUpdate = (registration: ServiceWorkerRegistration) => {
  const hasController = () => navigator.serviceWorker.controller !== null;
  if (registration.waiting && hasController()) offerWorker(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && hasController()) offerWorker(worker);
    });
  });
  // The browser checks for a new sw.js only when it loads the page. An installed app often comes
  // back from the background without a load, so the page asks for the check, at most once an hour.
  // The load just checked, so the first check is an hour later. Offline, the check fails.
  lastCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS)
      return;
    lastCheck = Date.now();
    registration.update().catch(() => undefined);
  });
  // Only the Reload of this window reloads it. When another window applies the update, this
  // window keeps its work and its message: its Reload then only reloads.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!applying || reloaded) return;
    reloaded = true;
    window.location.reload();
  });
};

/**
 * Activates the new worker, then reloads the page one time when it takes control. The encrypted
 * writes of the app lock end first, so that the reload does not lose the last change.
 */
export async function applyUpdate(): Promise<void> {
  const worker = newWorker;
  if (!worker) return;
  await flushStorage();
  applying = true;
  if (worker.state === 'installed') {
    worker.postMessage(SKIP_WAITING_MESSAGE);
  } else {
    // Another window activated it already, so no controllerchange comes for this message
    reloaded = true;
    window.location.reload();
  }
}

/**
 * Registers the service worker that the build writes to dist/sw.js. It runs from the app bundle,
 * so index.html needs no inline script and the CSP needs no 'unsafe-inline' for scripts.
 * The app works without the service worker, so a failed registration is ignored.
 */
export async function registerServiceWorker(): Promise<void> {
  if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  if (!registration) return;
  activeRegistration = registration;
  watchForUpdate(registration);
}

/** The result of **Check for updates** in Settings. */
export type UpdateCheckResult = 'ready' | 'latest' | 'failed' | 'unavailable';

/** Resolves with the state of the worker when it is no longer `installing`. */
const settled = (worker: ServiceWorker): Promise<ServiceWorkerState> =>
  new Promise(resolve => {
    if (worker.state !== 'installing') {
      resolve(worker.state);
      return;
    }
    // An installing worker changes only to `installed` or `redundant`
    worker.addEventListener('statechange', () => resolve(worker.state));
  });

/**
 * Asks the browser for a new sw.js at once, for **Check for updates** in Settings. It only
 * checks: it does not delete a cache, unregister the worker or touch the saved data.
 */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const registration = activeRegistration;
  if (!registration) return 'unavailable';
  if (newWorker) return 'ready';
  lastCheck = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A stalled network must not keep the check open: after the timeout, it fails
  const timeout = new Promise<UpdateCheckResult>(resolve => {
    timer = setTimeout(() => resolve('failed'), UPDATE_CHECK_TIMEOUT_MS);
  });
  const result = await Promise.race([runCheck(registration), timeout]);
  clearTimeout(timer);
  return result;
}

async function runCheck(registration: ServiceWorkerRegistration): Promise<UpdateCheckResult> {
  try {
    await registration.update();
  } catch {
    return 'failed';
  }
  // The update resolves when the new worker starts to install, before `updatefound`. Thus, the
  // check offers the installed worker itself and does not wait for the listener of `updatefound`.
  const worker = registration.installing;
  if (!worker) return 'latest';
  if ((await settled(worker)) === 'redundant') return 'failed';
  // Without a controller, this is the first install: it activates at once
  if (navigator.serviceWorker.controller === null) return 'latest';
  offerWorker(worker);
  return 'ready';
}
