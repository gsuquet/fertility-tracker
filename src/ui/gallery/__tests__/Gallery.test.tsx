import { fireEvent, screen } from '@solidjs/testing-library';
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
});
