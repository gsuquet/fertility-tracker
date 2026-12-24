import { act, renderHook } from '../../test/watch';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SKIP_WAITING } from '../../sw/serviceWorker';

type Listener = () => void;

/** A fake worker: `setState` changes its state and calls its `statechange` listeners. */
const makeWorker = (state = 'installing') => {
  const listeners: Listener[] = [];
  const worker = {
    state,
    postMessage: vi.fn(),
    addEventListener: (_type: string, listener: Listener) => listeners.push(listener),
    setState(state: string) {
      worker.state = state;
      for (const listener of listeners) listener();
    },
  };
  return worker;
};

const makeRegistration = (waiting: ReturnType<typeof makeWorker> | null = null) => {
  const listeners: Listener[] = [];
  const registration = {
    waiting,
    installing: null as ReturnType<typeof makeWorker> | null,
    update: vi.fn(() => Promise.resolve()),
    addEventListener: (_type: string, listener: Listener) => listeners.push(listener),
    /** A new worker starts to install. */
    find(worker: ReturnType<typeof makeWorker> | null) {
      registration.installing = worker;
      for (const listener of listeners) listener();
    },
  };
  return registration;
};

const register = vi.fn();
let controllerListeners: Listener[] = [];

const setServiceWorker = (controller: object | null) =>
  Object.defineProperty(navigator, 'serviceWorker', {
    value: {
      register,
      controller,
      addEventListener: (_type: string, listener: Listener) => controllerListeners.push(listener),
    },
    configurable: true,
  });

const setSecureContext = (value: boolean) =>
  Object.defineProperty(window, 'isSecureContext', { value, configurable: true });

/** A fresh module for each test: the waiting worker is module state. */
const load = async () => {
  vi.resetModules();
  const worker = await import('../registerServiceWorker');
  const useUpdateReady = () => [worker.subscribeToUpdate, worker.isUpdateReady] as const;
  return { ...worker, useUpdateReady };
};

describe('registerServiceWorker', () => {
  beforeEach(() => {
    controllerListeners = [];
    register.mockReset().mockResolvedValue(makeRegistration());
    setServiceWorker({});
    setSecureContext(true);
    vi.stubEnv('PROD', true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Reflect.deleteProperty(navigator, 'serviceWorker');
    Reflect.deleteProperty(window, 'isSecureContext');
  });

  it('registers the service worker next to the page in a secure production build', async () => {
    const { registerServiceWorker } = await load();
    await registerServiceWorker();
    expect(register).toHaveBeenCalledWith('./sw.js');
  });

  it('does not register in development', async () => {
    const { registerServiceWorker } = await load();
    vi.stubEnv('PROD', false);
    await registerServiceWorker();
    expect(register).not.toHaveBeenCalled();
  });

  it('does not register in a context that is not secure', async () => {
    const { registerServiceWorker } = await load();
    setSecureContext(false);
    await registerServiceWorker();
    expect(register).not.toHaveBeenCalled();
  });

  it('does nothing when the browser has no service workers', async () => {
    const { registerServiceWorker } = await load();
    Reflect.deleteProperty(navigator, 'serviceWorker');
    await expect(registerServiceWorker()).resolves.toBeUndefined();
  });

  it('ignores a failed registration, because the app works without it', async () => {
    const { registerServiceWorker } = await load();
    register.mockRejectedValue(new Error('blocked'));
    await expect(registerServiceWorker()).resolves.toBeUndefined();
  });
});

describe('update of a new version', () => {
  beforeEach(() => {
    controllerListeners = [];
    setSecureContext(true);
    vi.stubEnv('PROD', true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Reflect.deleteProperty(navigator, 'serviceWorker');
    Reflect.deleteProperty(window, 'isSecureContext');
    Reflect.deleteProperty(document, 'visibilityState');
    vi.useRealTimers();
  });

  it('finds a worker that already waits when the page has a controller', async () => {
    const { registerServiceWorker, useUpdateReady } = await load();
    register.mockResolvedValue(makeRegistration(makeWorker()));
    setServiceWorker({});
    const { result } = renderHook(() => useUpdateReady());
    expect(result.current).toBe(false);
    await act(registerServiceWorker);
    expect(result.current).toBe(true);
  });

  it('does not take the first install for an update', async () => {
    const { registerServiceWorker, useUpdateReady } = await load();
    const registration = makeRegistration(makeWorker());
    register.mockResolvedValue(registration);
    setServiceWorker(null);
    const { result } = renderHook(() => useUpdateReady());
    await act(registerServiceWorker);
    const worker = makeWorker();
    act(() => {
      registration.find(worker);
      worker.setState('installed');
    });
    expect(result.current).toBe(false);
  });

  it('finds a new worker when it is installed', async () => {
    const { registerServiceWorker, useUpdateReady } = await load();
    const registration = makeRegistration();
    register.mockResolvedValue(registration);
    setServiceWorker({});
    const { result } = renderHook(() => useUpdateReady());
    await act(registerServiceWorker);
    act(() => registration.find(null));
    const worker = makeWorker();
    act(() => registration.find(worker));
    expect(result.current).toBe(false);
    act(() => worker.setState('installed'));
    expect(result.current).toBe(true);
  });

  it('activates the waiting worker and reloads one time when it takes control', async () => {
    const { applyUpdate, registerServiceWorker, SKIP_WAITING_MESSAGE } = await load();
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    const worker = makeWorker('installed');
    register.mockResolvedValue(makeRegistration(worker));
    setServiceWorker({});
    await registerServiceWorker();
    await applyUpdate();
    expect(worker.postMessage).toHaveBeenCalledWith(SKIP_WAITING);
    expect(SKIP_WAITING_MESSAGE).toBe(SKIP_WAITING);
    expect(reload).not.toHaveBeenCalled();
    for (const listener of controllerListeners) listener();
    for (const listener of controllerListeners) listener();
    expect(reload).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });

  it('ends the encrypted writes of the app lock before it applies the update', async () => {
    const { applyUpdate, registerServiceWorker } = await load();
    const storage = await import('../../utils/storage');
    let end: (saved: boolean) => void = () => undefined;
    vi.spyOn(storage, 'flushStorage').mockReturnValue(
      new Promise(resolve => {
        end = resolve;
      })
    );
    const worker = makeWorker('installed');
    register.mockResolvedValue(makeRegistration(worker));
    setServiceWorker({});
    await registerServiceWorker();
    const applied = applyUpdate();
    await Promise.resolve();
    expect(worker.postMessage).not.toHaveBeenCalled();
    end(true);
    await applied;
    expect(worker.postMessage).toHaveBeenCalledWith(SKIP_WAITING);
    vi.restoreAllMocks();
  });

  it('keeps the work of a window when another window applies the update', async () => {
    const { applyUpdate, registerServiceWorker, useUpdateReady } = await load();
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    const worker = makeWorker('installed');
    register.mockResolvedValue(makeRegistration(worker));
    setServiceWorker({});
    const { result } = renderHook(() => useUpdateReady());
    await act(registerServiceWorker);
    // Another window chose Reload: the new worker activates and takes control of this window too
    act(() => worker.setState('activated'));
    for (const listener of controllerListeners) listener();
    expect(reload).not.toHaveBeenCalled();
    expect(result.current).toBe(true);
    // Reload in this window now only reloads, because no worker waits for the message
    await applyUpdate();
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
    for (const listener of controllerListeners) listener();
    expect(reload).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });

  it('forgets a waiting worker that a newer worker replaces', async () => {
    const { registerServiceWorker, useUpdateReady } = await load();
    const older = makeWorker('installed');
    const registration = makeRegistration(older);
    register.mockResolvedValue(registration);
    setServiceWorker({});
    const { result } = renderHook(() => useUpdateReady());
    await act(registerServiceWorker);
    const newer = makeWorker();
    act(() => {
      registration.find(newer);
      newer.setState('installed');
    });
    act(() => older.setState('redundant'));
    expect(result.current).toBe(true);
    act(() => newer.setState('redundant'));
    expect(result.current).toBe(false);
  });

  it('checks for a new version at most once an hour when the page becomes visible', async () => {
    const { registerServiceWorker, UPDATE_CHECK_INTERVAL_MS } = await load();
    vi.useFakeTimers();
    const registration = makeRegistration();
    register.mockResolvedValue(registration);
    setServiceWorker({});
    await registerServiceWorker();
    const setVisibility = (state: DocumentVisibilityState) => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    // The load just checked, so a return within a day does not check again
    vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS - 1);
    setVisibility('visible');
    expect(registration.update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    setVisibility('hidden');
    expect(registration.update).not.toHaveBeenCalled();
    setVisibility('visible');
    expect(registration.update).toHaveBeenCalledOnce();
    setVisibility('visible');
    expect(registration.update).toHaveBeenCalledOnce();
    // Offline, the check fails. The page catches the error, so no unhandled rejection occurs
    const offline = Promise.reject(new Error('offline'));
    const handle = vi.spyOn(offline, 'catch');
    registration.update.mockReturnValueOnce(offline);
    vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS);
    setVisibility('visible');
    expect(registration.update).toHaveBeenCalledTimes(2);
    expect(handle).toHaveBeenCalledOnce();
    await expect(offline).rejects.toThrow('offline');
  });

  it('does nothing on Reload when no worker waits', async () => {
    const { applyUpdate } = await load();
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    setServiceWorker({});
    await applyUpdate();
    expect(reload).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe('checkForUpdate', () => {
  beforeEach(() => {
    controllerListeners = [];
    setSecureContext(true);
    vi.stubEnv('PROD', true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Reflect.deleteProperty(navigator, 'serviceWorker');
    Reflect.deleteProperty(window, 'isSecureContext');
    Reflect.deleteProperty(document, 'visibilityState');
    vi.useRealTimers();
  });

  /** Registers with a controller, or without one for the first install. */
  const setUp = async (registration = makeRegistration(), controller: object | null = {}) => {
    const module = await load();
    register.mockResolvedValue(registration);
    setServiceWorker(controller);
    await module.registerServiceWorker();
    return { ...module, registration };
  };

  it('is unavailable when no service worker is registered', async () => {
    const { checkForUpdate } = await load();
    await expect(checkForUpdate()).resolves.toBe('unavailable');
  });

  it('is unavailable after a failed registration', async () => {
    const { checkForUpdate, registerServiceWorker } = await load();
    setServiceWorker({});
    register.mockRejectedValue(new Error('blocked'));
    await registerServiceWorker();
    await expect(checkForUpdate()).resolves.toBe('unavailable');
  });

  it('is ready at once when a new version already waits', async () => {
    const { checkForUpdate, registration } = await setUp(makeRegistration(makeWorker('installed')));
    await expect(checkForUpdate()).resolves.toBe('ready');
    expect(registration.update).not.toHaveBeenCalled();
  });

  it('has the latest version when the server has the same worker', async () => {
    const { checkForUpdate, registration } = await setUp();
    await expect(checkForUpdate()).resolves.toBe('latest');
    expect(registration.update).toHaveBeenCalledOnce();
  });

  it('fails when the browser cannot check, for example offline', async () => {
    const { checkForUpdate, registration } = await setUp();
    registration.update.mockRejectedValueOnce(new Error('offline'));
    await expect(checkForUpdate()).resolves.toBe('failed');
  });

  it('waits for the install of a new version, then is ready', async () => {
    const { checkForUpdate, registration, useUpdateReady } = await setUp();
    const worker = makeWorker();
    registration.update.mockImplementationOnce(() => {
      registration.find(worker);
      return Promise.resolve();
    });
    const { result } = renderHook(() => useUpdateReady());
    const check = checkForUpdate();
    await act(async () => {
      await Promise.resolve();
      worker.setState('installed');
    });
    await expect(check).resolves.toBe('ready');
    expect(result.current).toBe(true);
  });

  it('is ready when the install ends before updatefound reaches the page', async () => {
    const { checkForUpdate, registration, useUpdateReady } = await setUp();
    const worker = makeWorker();
    // In a browser, the update resolves first and updatefound comes in a later task
    registration.update.mockImplementationOnce(() => {
      registration.installing = worker;
      return Promise.resolve();
    });
    const { result } = renderHook(() => useUpdateReady());
    const check = checkForUpdate();
    await act(async () => {
      await Promise.resolve();
      worker.setState('installed');
    });
    await expect(check).resolves.toBe('ready');
    expect(result.current).toBe(true);
  });

  it('fails after a timeout when the network stalls, and the install can still end later', async () => {
    const { checkForUpdate, registration, useUpdateReady, UPDATE_CHECK_TIMEOUT_MS } = await setUp();
    vi.useFakeTimers();
    const worker = makeWorker();
    registration.update.mockImplementationOnce(() => {
      registration.find(worker);
      return Promise.resolve();
    });
    const { result } = renderHook(() => useUpdateReady());
    const check = checkForUpdate();
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_TIMEOUT_MS);
    await expect(check).resolves.toBe('failed');
    act(() => worker.setState('installed'));
    expect(result.current).toBe(true);
  });

  it('counts as the hourly check, so a return to the app does not check again', async () => {
    const { checkForUpdate, registration, UPDATE_CHECK_INTERVAL_MS } = await setUp();
    vi.useFakeTimers();
    vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS);
    await checkForUpdate();
    expect(registration.update).toHaveBeenCalledOnce();
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(registration.update).toHaveBeenCalledOnce();
  });

  it('is ready when the new version installed before the update resolved', async () => {
    const { checkForUpdate, registration } = await setUp();
    const worker = makeWorker();
    registration.update.mockImplementationOnce(() => {
      registration.find(worker);
      worker.setState('installed');
      return Promise.resolve();
    });
    await expect(checkForUpdate()).resolves.toBe('ready');
  });

  it('fails when the new version does not install', async () => {
    const { checkForUpdate, registration } = await setUp();
    const worker = makeWorker();
    registration.update.mockImplementationOnce(() => {
      registration.find(worker);
      return Promise.resolve();
    });
    const check = checkForUpdate();
    await Promise.resolve();
    worker.setState('redundant');
    await expect(check).resolves.toBe('failed');
  });

  it('has the latest version after the first install, which activates at once', async () => {
    const { checkForUpdate, registration } = await setUp(makeRegistration(), null);
    const worker = makeWorker();
    registration.update.mockImplementationOnce(() => {
      registration.find(worker);
      return Promise.resolve();
    });
    const check = checkForUpdate();
    await Promise.resolve();
    worker.setState('installed');
    await expect(check).resolves.toBe('latest');
  });
});
