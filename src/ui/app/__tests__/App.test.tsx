import { render, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { STORAGE_LANGUAGE_KEY, STORAGE_THEME_KEY } from '../../../utils/storageKeys';
import { App } from '../App';

describe('App', () => {
  it('writes the language and the theme on the page', async () => {
    localStorage.setItem(STORAGE_LANGUAGE_KEY, 'fr');
    localStorage.setItem(STORAGE_THEME_KEY, 'dark');
    render(() => <App />);
    expect(document.documentElement.lang).toBe('fr');
    expect(document.documentElement.dataset.theme).toBe('dark');
    await userEvent.click(screen.getByRole('button', { name: 'Tableau' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Tableau' })).toBeInTheDocument();
  });
});
