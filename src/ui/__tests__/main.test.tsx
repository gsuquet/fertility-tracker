import { createRoot } from 'solid-js';

const render = vi.fn();
vi.mock('@solidjs/web', async original => ({ ...(await original()), render }));

describe('main entry point', () => {
  it('renders the app into #root', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    await import('../main');
    expect(render).toHaveBeenCalledWith(expect.any(Function), document.getElementById('root'));
    createRoot(dispose => {
      expect(render.mock.calls[0]?.[0]()).toBeTruthy();
      dispose();
    });
  });
});
