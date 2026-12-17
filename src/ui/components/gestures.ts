import {
  SHEET_CLOSE_DURATION,
  SHEET_DRAG_SLOP,
  flickVelocity,
  sheetDragProgress,
  shouldCloseSheet,
} from '../../domain/sheetDrag';
import type { DragSample } from '../../domain/sheetDrag';
import {
  SWIPE_EDGE,
  SWIPE_FOLLOW,
  SWIPE_SLIDE_DURATION,
  detectDaySwipe,
  swipeIntent,
} from '../../domain/swipe';
import type { SwipeDirection } from '../../domain/swipe';
import { reducedMotion } from '../state/transition';

/** The time after a swipe when a click is a part of the swipe, in milliseconds. */
const CLICK_AFTER_SWIPE = 100;
/** Fields and the parts that scroll sideways keep their own gestures. */
const OWN_GESTURE = 'input, textarea, select, [contenteditable="true"], [data-own-gesture]';

const startsInOwnGesture = (target: Element, root: Element) => {
  for (let el: Element | null = target; el && el !== root; el = el.parentElement) {
    if (el.matches(OWN_GESTURE)) return true;
    const { overflowX } = window.getComputedStyle(el);
    if ((overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth) {
      return true;
    }
  }
  return false;
};

const listen = (el: HTMLElement, handlers: Record<string, (event: never) => void>) => {
  const entries = Object.entries(handlers) as [string, EventListener][];
  for (const [type, handler] of entries) el.addEventListener(type, handler, type === 'click');
  return () => {
    for (const [type, handler] of entries) el.removeEventListener(type, handler, type === 'click');
  };
};

/**
 * A horizontal swipe of a finger or a pen calls `onSwipe`: `next` to the left, `prev` to the
 * right. The page follows the finger, slides out, then slides in. A vertical drag stays a scroll.
 * When `canSwipe` says no, the page goes back. Returns the removal of the listeners.
 */
export function attachDaySwipe(
  page: HTMLElement,
  onSwipe: (direction: SwipeDirection) => void,
  canSwipe: (direction: SwipeDirection) => boolean
) {
  let swipe: { id: number; x: number; y: number; time: number; tracking: boolean } | null = null;
  let pending: SwipeDirection | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let blockClickUntil = 0;
  const place = (transform: string, opacity: string, timing: string | null) => {
    page.style.transition = timing ? `transform ${timing}, opacity ${timing}` : 'none';
    page.style.transform = transform;
    page.style.opacity = opacity;
  };
  const finish = (direction: SwipeDirection | null) => {
    const timing = `${SWIPE_SLIDE_DURATION}ms ease-out`;
    if (reducedMotion()) {
      if (direction && canSwipe(direction)) onSwipe(direction);
      return;
    }
    // A second swipe during the slide first applies the first one
    if (direction && pending) {
      clearTimeout(timer);
      onSwipe(pending);
      pending = null;
    }
    if (!direction || !canSwipe(direction)) {
      place('', '', timing);
      return;
    }
    pending = direction;
    const out = direction === 'next' ? '-30%' : '30%';
    place(`translateX(${out})`, '0', timing);
    timer = setTimeout(() => {
      pending = null;
      onSwipe(direction);
      place(`translateX(${direction === 'next' ? '30%' : '-30%'})`, '0', null);
      // Read the layout, so that the slide in starts from this place
      void page.offsetWidth;
      place('', '', timing);
    }, SWIPE_SLIDE_DURATION);
  };
  const release = (event: PointerEvent, cancelled: boolean) => {
    const s = swipe;
    if (s?.id !== event.pointerId) return;
    swipe = null;
    if (!s.tracking) return;
    const direction = cancelled
      ? null
      : detectDaySwipe({
          dx: event.clientX - s.x,
          dy: event.clientY - s.y,
          duration: performance.now() - s.time,
        });
    // The button under the finger gets no click from a swipe
    if (direction) blockClickUntil = performance.now() + CLICK_AFTER_SWIPE;
    finish(direction);
  };
  const stop = listen(page, {
    pointerdown: (event: PointerEvent) => {
      const zoomed = (window.visualViewport?.scale ?? 1) > 1;
      if (swipe || event.pointerType === 'mouse' || zoomed) return;
      const nearEdge = event.clientX < SWIPE_EDGE || event.clientX > window.innerWidth - SWIPE_EDGE;
      if (nearEdge || startsInOwnGesture(event.target as Element, page)) return;
      const time = performance.now();
      swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, time, tracking: false };
    },
    pointermove: (event: PointerEvent) => {
      const s = swipe;
      if (s?.id !== event.pointerId) return;
      const dx = event.clientX - s.x;
      if (!s.tracking) {
        const intent = swipeIntent(dx, event.clientY - s.y);
        if (!intent) return;
        if (intent === 'other') {
          swipe = null;
          return;
        }
        s.tracking = true;
      }
      if (!reducedMotion()) place(`translateX(${dx * SWIPE_FOLLOW}px)`, '', null);
    },
    pointerup: (event: PointerEvent) => release(event, false),
    pointercancel: (event: PointerEvent) => release(event, true),
    click: (event: MouseEvent) => {
      if (performance.now() >= blockClickUntil) return;
      blockClickUntil = 0;
      event.preventDefault();
      event.stopPropagation();
    },
  });
  return () => {
    clearTimeout(timer);
    stop();
  };
}

/** The handle and the header of a sheet: a drag there moves the sheet. */
const GRIP = '.sheet-grip, header';
/** A tap on these stays a tap. */
const CONTROLS = 'button, a, input, select, textarea, label';

/**
 * A drag down on the header of a bottom sheet moves it, and a long drag or a flick closes it, on
 * a phone. A short drag puts it back. Returns the removal of the listeners.
 */
export function attachSheetDrag(sheet: HTMLElement, close: () => void) {
  let drag: { id: number; startY: number; moving: boolean; samples: DragSample[] } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const style = (transform: string, progress: string | null, timing: string | null) => {
    sheet.style.transition = timing ? `transform ${timing}` : 'none';
    sheet.style.transform = transform;
    if (progress === null) sheet.style.removeProperty('--sheet-drag');
    else sheet.style.setProperty('--sheet-drag', progress);
  };
  const end = (event: PointerEvent, cancelled: boolean) => {
    const d = drag;
    if (d?.id !== event.pointerId) return;
    drag = null;
    if (!d.moving) return;
    const height = sheet.getBoundingClientRect().height;
    const distance = Math.max(0, event.clientY - d.startY);
    const velocity = flickVelocity(d.samples, performance.now());
    const timing = reducedMotion() ? null : `${SHEET_CLOSE_DURATION}ms ease-out`;
    if (cancelled || !shouldCloseSheet({ distance, height, velocity })) {
      style('', null, timing);
      return;
    }
    if (!timing) {
      close();
      return;
    }
    // The sheet slides away: a tap during the slide does nothing
    sheet.style.pointerEvents = 'none';
    style('translateY(100%)', '1', timing);
    timer = setTimeout(() => {
      sheet.style.pointerEvents = '';
      style('', null, null);
      close();
    }, SHEET_CLOSE_DURATION);
  };
  const stop = listen(sheet, {
    pointerdown: (event: PointerEvent) => {
      const target = event.target as Element;
      const phone = window.matchMedia('(max-width: 640px)').matches;
      if (drag || !phone || !target.closest(GRIP) || target.closest(CONTROLS)) return;
      drag = { id: event.pointerId, startY: event.clientY, moving: false, samples: [] };
    },
    pointermove: (event: PointerEvent) => {
      const d = drag;
      if (d?.id !== event.pointerId) return;
      const distance = event.clientY - d.startY;
      if (!d.moving && distance < SHEET_DRAG_SLOP) return;
      d.moving = true;
      const time = performance.now();
      d.samples = [...d.samples, { y: event.clientY, time }];
      const height = sheet.getBoundingClientRect().height;
      const down = Math.max(0, distance);
      style(`translateY(${down}px)`, String(sheetDragProgress(down, height)), null);
    },
    pointerup: (event: PointerEvent) => end(event, false),
    pointercancel: (event: PointerEvent) => end(event, true),
  });
  return () => {
    clearTimeout(timer);
    stop();
  };
}
