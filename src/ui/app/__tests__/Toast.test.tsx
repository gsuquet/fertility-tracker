import { screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { renderWithApp } from '../../test/render';
import { Toast } from '../Toast';

describe('Toast', () => {
  afterEach(() => vi.useRealTimers());

  it('shows a note without Undo, and hides it after a while', () => {
    vi.useFakeTimers();
    const { app } = renderWithApp(() => <Toast />);
    app.nav.showToast('Done');
    flush();
    expect(screen.getByRole('status')).toHaveTextContent('Done');
    expect(screen.queryByRole('button')).toBeNull();
    vi.advanceTimersByTime(6000);
    flush();
    expect(app.nav.toast()).toBeNull();
  });
});
