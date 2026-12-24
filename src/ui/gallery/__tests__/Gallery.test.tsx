import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { renderWithApp } from '../../test/render';
import { Gallery } from '../Gallery';

describe('Gallery', () => {
  it('shows the parts of the interface and switches the theme', () => {
    const { app } = renderWithApp(() => <Gallery />);
    expect(screen.getByRole('heading', { name: 'Component gallery' })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: /Peak Day/ }).length).toBeGreaterThan(0);
    const before = app.theme.effective();
    fireEvent.click(screen.getByRole('button', { name: 'Switch theme' }));
    flush();
    expect(app.theme.effective()).not.toBe(before);
    fireEvent.click(screen.getByRole('button', { name: 'Switch theme' }));
    flush();
    expect(app.theme.effective()).toBe(before);
    fireEvent.click(screen.getByRole('switch', { name: /Toggle/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Second/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Row with a hint/ }));
    flush();
    expect(screen.getByRole('switch', { name: /Toggle/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('shows the update banner, and the update card in each state', () => {
    renderWithApp(() => <Gallery />);
    const section = (name: string) =>
      within(screen.getByRole('heading', { name }).closest('section') as HTMLElement);
    const banner = section('Update banner');
    fireEvent.click(banner.getByRole('button', { name: 'Reload' }));
    fireEvent.click(banner.getByRole('button', { name: 'Close the update message' }));
    expect(banner.getByText('A new version is ready.')).toBeInTheDocument();
    const card = section('Update card in About');
    expect(card.getAllByRole('figure')).toHaveLength(7);
    for (const name of ['Check for updates', 'Reload to update', 'Back up now']) {
      fireEvent.click(card.getAllByRole('button', { name })[0] as HTMLElement);
    }
    expect(card.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    expect(card.getByText('You have the latest version.')).toBeInTheDocument();
  });
});
