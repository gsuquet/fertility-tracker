import { fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { Shell } from '../../app/Shell';
import { renderWithApp } from '../../test/render';
import { parseTabHash } from '../nav';

const depth = () => (window.history.state as { ftLayerDepth?: number } | null)?.ftLayerDepth;
const back = async (check: () => void) => {
  window.history.back();
  await waitFor(() => {
    flush();
    check();
  });
};
const settled = () => new Promise(resolve => setTimeout(resolve, 0));

describe('history', () => {
  it('reads the page of a hash', () => {
    expect(parseTabHash('#chart')).toBe('chart');
    expect(parseTabHash('#analytics')).toBe('insights');
    expect(parseTabHash('#other')).toBe('today');
    expect(parseTabHash('')).toBe('today');
  });

  it('keeps the page in the hash, and goes back to the previous page', async () => {
    window.history.replaceState(null, '', '/#calendar');
    const { app } = renderWithApp(() => <Shell />);
    expect(app.nav.tab()).toBe('calendar');
    fireEvent.click(screen.getByRole('button', { name: 'Chart' }));
    flush();
    await settled();
    expect(window.location.hash).toBe('#chart');
    await back(() => expect(app.nav.tab()).toBe('calendar'));
    window.location.hash = '#insights';
    await waitFor(() => {
      flush();
      expect(app.nav.tab()).toBe('insights');
    });
    // A swipe Back of Safari animates by itself
    window.history.replaceState({ ftLayerDepth: 0 }, '', '/#chart');
    const swipe = new PopStateEvent('popstate', { state: { ftLayerDepth: 0 } });
    Object.defineProperty(swipe, 'hasUAVisualTransition', { value: true });
    window.dispatchEvent(swipe);
    flush();
    expect(app.nav.tab()).toBe('chart');
  });

  it('closes the top layer with Back, one by one', async () => {
    const { app } = renderWithApp(() => <Shell />);
    app.nav.openSettings();
    flush();
    app.nav.openSettings('about');
    flush();
    await settled();
    expect(depth()).toBe(2);
    app.nav.openGuide('all');
    flush();
    await settled();
    expect(depth()).toBe(3);
    await back(() => expect(app.nav.guide()).toBeNull());
    await back(() => expect(app.nav.settings()).toBe('home'));
    await back(() => expect(app.nav.settings()).toBeNull());
    expect(app.nav.tab()).toBe('today');
  });

  it('removes the entry of a layer that closes in another way', async () => {
    const { app } = renderWithApp(() => <Shell />);
    app.nav.openGuide('all');
    flush();
    await settled();
    expect(depth()).toBe(1);
    app.nav.closeGuide();
    flush();
    await waitFor(() => expect(depth()).toBe(0));
    app.nav.openSettings();
    flush();
    await settled();
    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    flush();
    await waitFor(() => {
      expect(window.location.hash).toBe('#calendar');
      expect(depth()).toBe(0);
    });
  });

  it('goes back to the entry of the page after a reload with layers open', async () => {
    window.history.pushState({ ftLayerDepth: 0 }, '', '/#chart');
    window.history.pushState({ ftLayerDepth: 1 }, '');
    const { app } = renderWithApp(() => <Shell />);
    // The hash of the way back is not a page change of the user
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.nav.tab()).toBe('chart');
    await waitFor(() => expect(depth()).toBe(0));
    expect(window.location.hash).toBe('#chart');
  });
});
