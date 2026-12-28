import { createRoot, flush } from 'solid-js';
import { STORAGE_THEME_KEY } from '../../../utils/storageKeys';
import { createTheme } from '../theme';

type Listener = (event: { matches: boolean }) => void;

const mockDevice = (dark: boolean) => {
  const listeners = new Set<Listener>();
  const query = {
    matches: dark,
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
  };
  vi.spyOn(window, 'matchMedia').mockReturnValue(query as unknown as MediaQueryList);
  return {
    listeners,
    change: (matches: boolean) => {
      for (const listener of listeners) listener({ matches });
    },
  };
};

describe('createTheme', () => {
  afterEach(() => vi.restoreAllMocks());

  it('follows the device until a theme is chosen', () => {
    const device = mockDevice(false);
    const { theme, dispose } = createRoot(dispose => ({ theme: createTheme(), dispose }));
    flush();
    expect(theme.choice()).toBe('system');
    expect(theme.effective()).toBe('light');

    device.change(true);
    flush();
    expect(theme.effective()).toBe('dark');

    theme.choose('light');
    flush();
    expect(theme.effective()).toBe('light');
    expect(localStorage.getItem(STORAGE_THEME_KEY)).toBe('light');

    dispose();
    expect(device.listeners.size).toBe(0);
  });

  it('reads the theme saved by 1.x and ignores anything else', () => {
    mockDevice(true);
    localStorage.setItem(STORAGE_THEME_KEY, 'dark');
    expect(createRoot(() => createTheme()).choice()).toBe('dark');
    localStorage.setItem(STORAGE_THEME_KEY, 'sepia');
    const theme = createRoot(() => createTheme());
    expect(theme.choice()).toBe('system');
    expect(theme.effective()).toBe('dark');
  });

  it('writes the theme on the page and in the browser bar', () => {
    mockDevice(false);
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
    const theme = createRoot(() => createTheme());
    theme.choose('dark');
    flush();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(meta.content).toBe('#14181f');
    theme.choose('light');
    flush();
    expect(meta.content).toBe('#f8f6f1');
    meta.remove();
  });
});
