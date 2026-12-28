import { fireEvent, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { vi } from 'vitest';

/** Clicks the button with this name. */
export const click = (name: string | RegExp, where: HTMLElement = document.body) => {
  fireEvent.click(within(where).getByRole('button', { name }));
  flush();
};

/** Waits until the check passes. */
export const until = (check: () => void) =>
  vi.waitFor(
    () => {
      flush();
      check();
    },
    { timeout: 3000 }
  );
