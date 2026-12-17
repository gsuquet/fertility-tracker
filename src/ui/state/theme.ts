import { createMemo, createSignal, onSettled } from 'solid-js';
import { readStorage, writeStorage } from '../../utils/storage';
import { STORAGE_THEME_KEY } from '../../utils/storageKeys';

export type ThemeChoice = 'system' | 'light' | 'dark';

const COLORS = { light: '#f8f6f1', dark: '#14181f' } as const;
const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

export type Theme = ReturnType<typeof createTheme>;

/**
 * The theme. 1.x saved `light` or `dark`, and still reads both. `system` follows the device; 1.x
 * reads it as no choice and follows the device too.
 */
export function createTheme() {
  const saved = readStorage(STORAGE_THEME_KEY);
  const [choice, setChoice] = createSignal<ThemeChoice>(
    saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system'
  );
  const [systemDark, setSystemDark] = createSignal(darkQuery().matches);
  const effective = createMemo(() => {
    const value = choice();
    return value === 'system' ? (systemDark() ? 'dark' : 'light') : value;
  });

  onSettled(() => {
    const query = darkQuery();
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  });

  return {
    choice,
    effective,
    choose(next: ThemeChoice) {
      writeStorage(STORAGE_THEME_KEY, next);
      setChoice(next);
    },
    /** Writes the theme on the page and in the browser bar. */
    apply(theme: 'light' | 'dark') {
      document.documentElement.dataset.theme = theme;
      for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
        meta.setAttribute('content', COLORS[theme]);
      }
    },
  };
}
