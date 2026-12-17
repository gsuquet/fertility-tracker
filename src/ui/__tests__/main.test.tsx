import type * as Web from '@solidjs/web';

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

  it('renders the gallery in development', async () => {
    window.history.replaceState(null, '', '/#gallery');
    await import('../main');
    await vi.waitFor(() => expect(render).toHaveBeenCalled());
    await renderedOnce();
  });
});
