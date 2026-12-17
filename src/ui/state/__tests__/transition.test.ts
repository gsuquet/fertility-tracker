import { runViewTransition } from '../transition';

const root = document.documentElement;

describe('runViewTransition', () => {
  afterEach(() => Reflect.deleteProperty(document, 'startViewTransition'));

  it('runs the update at once without the API', () => {
    const update = vi.fn();
    runViewTransition(update, 'forward');
    expect(update).toHaveBeenCalled();
    expect(root.dataset.pageTransition).toBeUndefined();
  });

  it('runs the update at once with reduced motion', () => {
    const start = vi.fn();
    Object.defineProperty(document, 'startViewTransition', { value: start, configurable: true });
    const original = window.matchMedia;
    window.matchMedia = () => ({ matches: true }) as MediaQueryList;
    const update = vi.fn();
    runViewTransition(update, 'back');
    expect(update).toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    window.matchMedia = original;
  });

  it('slides in a direction, and only the newest transition removes it', async () => {
    const ends: (() => void)[] = [];
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: (callback: () => void) => {
        callback();
        return {
          ready: Promise.reject(new Error('skipped')),
          finished: new Promise<void>(resolve => ends.push(resolve)),
        };
      },
    });
    const update = vi.fn();
    runViewTransition(update, 'forward');
    expect(update).toHaveBeenCalled();
    expect(root.dataset.pageTransition).toBe('forward');
    runViewTransition(update, 'back');
    expect(root.dataset.pageTransition).toBe('back');
    ends[0]?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(root.dataset.pageTransition).toBe('back');
    ends[1]?.();
    await vi.waitFor(() => expect(root.dataset.pageTransition).toBeUndefined());
  });
});
