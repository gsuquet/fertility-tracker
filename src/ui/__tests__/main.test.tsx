import type * as Web from '@solidjs/web';
import { createLock } from '../../domain/appLock';
import { closeLockedStorage } from '../../utils/storage';
import { STORAGE_LOCK_KEY } from '../../utils/storageKeys';

const render = vi.fn();
vi.mock('@solidjs/web', async original => ({ ...(await original()), render }));
const registerServiceWorker = vi.fn(async () => undefined);
vi.mock('../../pwa/registerServiceWorker', async original => ({
  ...(await original()),
  registerServiceWorker,
}));

/** Renders for real what main gave to render. */
const renderedOnce = async () => {
  const web = await vi.importActual<typeof Web>('@solidjs/web');
  const host = document.createElement('div');
  const dispose = web.render(render.mock.calls[0]?.[0], host);
  expect(host.textContent).not.toBe('');
  dispose();
};

describe('main entry point', () => {
  beforeEach(() => {
    vi.resetModules();
    render.mockReset();
    document.body.innerHTML = '<div id="root"></div>';
  });
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('renders the app into #root and registers the service worker', async () => {
    await import('../main');
    expect(registerServiceWorker).toHaveBeenCalled();
    expect(render).toHaveBeenCalledWith(expect.any(Function), document.getElementById('root'));
    await renderedOnce();
  });

  it('goes back to the app address after a sign-in', async () => {
    window.history.replaceState(null, '', '/sign-in');
    await import('../main');
    expect(window.location.pathname).toBe('/');
  });

  it('renders the gallery in development', async () => {
    window.history.replaceState(null, '', '/#gallery');
    await import('../main');
    await vi.waitFor(() => expect(render).toHaveBeenCalled());
    await renderedOnce();
  });

  it('shows the lock screen first, and the app after the unlock', async () => {
    const { record } = await createLock('482913');
    localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(record));
    const web = await vi.importActual<typeof Web>('@solidjs/web');
    render.mockImplementation((code, element) => web.render(code, element));
    await import('../main');
    const root = document.getElementById('root') as HTMLElement;
    expect(root.textContent).toContain('Fertility tracker is locked');
    const input = root.querySelector('input') as HTMLInputElement;
    input.value = '482913';
    root.querySelector('form')?.requestSubmit();
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(2), { timeout: 4000 });
    expect(render).toHaveBeenLastCalledWith(expect.any(Function), root);
    expect(root.textContent).not.toContain('Fertility tracker is locked');
    root.textContent = '';
    await closeLockedStorage();
  });

  it('starts again when another tab turned the lock off during the unlock', async () => {
    const { record } = await createLock('482913');
    localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(record));
    const web = await vi.importActual<typeof Web>('@solidjs/web');
    render.mockImplementation((code, element) => web.render(code, element));
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    await import('../main');
    const root = document.getElementById('root') as HTMLElement;
    localStorage.removeItem(STORAGE_LOCK_KEY);
    (root.querySelector('input') as HTMLInputElement).value = '482913';
    root.querySelector('form')?.requestSubmit();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce(), { timeout: 4000 });
    expect(render).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
    root.textContent = '';
  });
});
