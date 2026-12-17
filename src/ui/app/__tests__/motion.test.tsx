import { fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Shell } from '../Shell';

const today = getTodayStr();
const pointer = (el: Element, type: string, x: number) => {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 300 });
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' } });
  el.dispatchEvent(event);
};
const swipe = (el: Element, from: number, to: number) => {
  pointer(el, 'pointerdown', from);
  pointer(el, 'pointermove', (from + to) / 2);
  pointer(el, 'pointerup', to);
};

describe('gestures and vibration', () => {
  afterEach(() => Reflect.deleteProperty(navigator, 'vibrate'));

  it('swipes to the previous day and back, never after today', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { app, container } = renderWithApp(() => <Shell />);
      const page = container.querySelector('.today') as HTMLElement;
      swipe(page, 300, 100);
      vi.runAllTimers();
      flush();
      expect(app.nav.selected()).toBe(today);
      swipe(page, 100, 300);
      vi.runAllTimers();
      flush();
      expect(app.nav.selected()).toBe(addDays(today, -1));
      swipe(page, 300, 100);
      vi.runAllTimers();
      flush();
      expect(app.nav.selected()).toBe(today);
    } finally {
      vi.useRealTimers();
    }
  });

  it('vibrates on a tab and a save, until the setting turns it off', () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    storeObservations([{ id: 'a', date: addDays(today, -1), bleeding: 'H' }]);
    const { app } = renderWithApp(() => <Shell />);
    fireEvent.click(screen.getByRole('button', { name: 'Chart' }));
    flush();
    expect(vibrate).toHaveBeenCalledTimes(1);
    app.nav.openSettings();
    flush();
    const toggle = screen.getByRole('switch', { name: /Vibration/ });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    flush();
    expect(screen.getByRole('switch', { name: /Vibration/ })).toHaveAttribute(
      'aria-checked',
      'false'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    flush();
    expect(vibrate).toHaveBeenCalledTimes(1);
  });
});
