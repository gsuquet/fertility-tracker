import { SHEET_CLOSE_DURATION } from '../../../domain/sheetDrag';
import { SWIPE_SLIDE_DURATION } from '../../../domain/swipe';
import { attachDaySwipe, attachSheetDrag } from '../gestures';

/** A pointer event with a position, as jsdom has no PointerEvent constructor for all fields. */
const pointer = (
  el: Element,
  type: string,
  init: { x?: number; y?: number; id?: number; kind?: string } = {}
) => {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.x ?? 0,
    clientY: init.y ?? 0,
  });
  Object.defineProperties(event, {
    pointerId: { value: init.id ?? 1 },
    pointerType: { value: init.kind ?? 'touch' },
  });
  el.dispatchEvent(event);
  return event;
};
const setMedia = (matches: (query: string) => boolean) => {
  vi.mocked(window.matchMedia).mockImplementation(
    query => ({ matches: matches(query), media: query }) as MediaQueryList
  );
};
const reduced = (query: string) => query.includes('reduce');

describe('attachDaySwipe', () => {
  let page: HTMLDivElement;
  let button: HTMLButtonElement;
  const onSwipe = vi.fn();
  let allowed = true;
  let stop: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    onSwipe.mockReset();
    allowed = true;
    page = document.createElement('div');
    button = document.createElement('button');
    page.append(button);
    document.body.append(page);
    setMedia(() => false);
    stop = attachDaySwipe(page, onSwipe, () => allowed);
  });
  afterEach(() => {
    stop();
    page.remove();
    vi.useRealTimers();
  });
  const swipe = (from: number, to: number, y = 300) => {
    pointer(button, 'pointerdown', { x: from, y: 300 });
    pointer(button, 'pointermove', { x: (from + to) / 2, y: (300 + y) / 2 });
    pointer(button, 'pointermove', { x: to, y });
    pointer(button, 'pointerup', { x: to, y });
  };

  it('slides out, changes the day, slides in, and the button gets no click', () => {
    swipe(300, 100);
    expect(page.style.transform).toBe('translateX(-30%)');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    button.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    vi.advanceTimersByTime(SWIPE_SLIDE_DURATION);
    expect(onSwipe).toHaveBeenCalledWith('next');
    expect(page.style.transform).toBe('');
    const later = new MouseEvent('click', { bubbles: true, cancelable: true });
    button.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });

  it('applies a first swipe when a second comes during the slide', () => {
    swipe(100, 300);
    swipe(100, 300);
    expect(onSwipe).toHaveBeenCalledWith('prev');
    vi.advanceTimersByTime(SWIPE_SLIDE_DURATION);
    expect(onSwipe).toHaveBeenCalledTimes(2);
  });

  it('puts the page back when the day cannot change or the move is short', () => {
    allowed = false;
    swipe(300, 100);
    swipe(300, 280);
    vi.advanceTimersByTime(SWIPE_SLIDE_DURATION);
    expect(onSwipe).not.toHaveBeenCalled();
    expect(page.style.transform).toBe('');
  });

  it('keeps a scroll, a mouse, the edges, fields, a cancel and other pointers', () => {
    swipe(300, 290, 500);
    pointer(button, 'pointerdown', { x: 300, kind: 'mouse' });
    pointer(button, 'pointerdown', { x: 5 });
    pointer(button, 'pointerdown', { x: window.innerWidth - 5 });
    const field = document.createElement('input');
    page.append(field);
    pointer(field, 'pointerdown', { x: 300 });
    pointer(button, 'pointerdown', { x: 300, y: 300 });
    pointer(button, 'pointerdown', { x: 300, y: 300, id: 2 });
    pointer(button, 'pointermove', { x: 302, y: 300, id: 2 });
    pointer(button, 'pointermove', { x: 302, y: 300 });
    pointer(button, 'pointerup', { x: 300, y: 300, id: 2 });
    pointer(button, 'pointerup', { x: 302, y: 300 });
    pointer(button, 'pointerdown', { x: 300, y: 300 });
    pointer(button, 'pointermove', { x: 100, y: 300 });
    pointer(button, 'pointercancel', { x: 100, y: 300 });
    vi.advanceTimersByTime(SWIPE_SLIDE_DURATION);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it('skips a part that scrolls sideways, and a zoomed page', () => {
    const strip = document.createElement('div');
    strip.style.overflowX = 'auto';
    Object.defineProperties(strip, { scrollWidth: { value: 500 }, clientWidth: { value: 100 } });
    page.append(strip);
    pointer(strip, 'pointerdown', { x: 300 });
    pointer(strip, 'pointermove', { x: 100 });
    pointer(strip, 'pointerup', { x: 100 });
    Object.defineProperty(window, 'visualViewport', { value: { scale: 2 }, configurable: true });
    swipe(300, 100);
    Reflect.deleteProperty(window, 'visualViewport');
    vi.advanceTimersByTime(SWIPE_SLIDE_DURATION);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it('changes the day at once with reduced motion', () => {
    setMedia(reduced);
    swipe(300, 100);
    expect(onSwipe).toHaveBeenCalledWith('next');
    allowed = false;
    swipe(100, 300);
    expect(onSwipe).toHaveBeenCalledTimes(1);
  });
});

describe('attachSheetDrag', () => {
  let sheet: HTMLDivElement;
  let header: HTMLElement;
  const close = vi.fn();
  let stop: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    close.mockReset();
    sheet = document.createElement('div');
    header = document.createElement('header');
    header.append(document.createElement('button'));
    sheet.append(header, document.createElement('p'));
    sheet.getBoundingClientRect = () => ({ height: 400 }) as DOMRect;
    document.body.append(sheet);
    setMedia(query => query.includes('max-width'));
    stop = attachSheetDrag(sheet, close);
  });
  afterEach(() => {
    stop();
    sheet.remove();
    vi.useRealTimers();
  });
  const drag = (to: number, at = header) => {
    pointer(at, 'pointerdown', { y: 0 });
    pointer(at, 'pointermove', { y: 4 });
    pointer(at, 'pointermove', { y: to });
    vi.advanceTimersByTime(300);
    pointer(at, 'pointerup', { y: to });
  };

  it('closes after a long drag down, with a slide', () => {
    drag(300);
    expect(sheet.style.transform).toBe('translateY(100%)');
    vi.advanceTimersByTime(SHEET_CLOSE_DURATION);
    expect(close).toHaveBeenCalled();
  });

  it('puts the sheet back after a short drag, a drag up or a cancel', () => {
    drag(40);
    drag(-50);
    pointer(header, 'pointerdown', { y: 0 });
    pointer(header, 'pointermove', { y: 300 });
    expect(sheet.style.getPropertyValue('--sheet-drag')).toBe('0.75');
    pointer(header, 'pointercancel', { y: 300 });
    expect(sheet.style.transform).toBe('');
    expect(close).not.toHaveBeenCalled();
  });

  it('ignores a tap, the body, a button, another pointer and a wide screen', () => {
    pointer(header, 'pointerdown', { y: 0 });
    pointer(header, 'pointermove', { y: 3, id: 2 });
    pointer(header, 'pointerup', { y: 3, id: 2 });
    pointer(header, 'pointerdown', { y: 0, id: 2 });
    pointer(header, 'pointerup', { y: 3 });
    drag(300, sheet.querySelector('p') as HTMLElement);
    drag(300, header.querySelector('button') as HTMLElement);
    setMedia(() => false);
    drag(300);
    expect(close).not.toHaveBeenCalled();
  });

  it('closes at once with reduced motion', () => {
    setMedia(query => query.includes('max-width') || reduced(query));
    drag(300);
    expect(close).toHaveBeenCalled();
  });
});
