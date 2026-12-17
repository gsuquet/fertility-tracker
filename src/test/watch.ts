type Source<T> = readonly [subscribe: (listener: () => void) => () => void, get: () => T];

/** Follows a value of a module as a component does: `result.current` changes on each notice. */
export function renderHook<T>(use: () => Source<T>) {
  const [subscribe, get] = use();
  const result = { current: get() };
  const unmount = subscribe(() => {
    result.current = get();
  });
  return { result, unmount };
}

/** Runs a step at once. The steps of a module need no render to wait for. */
export const act = <T>(step: () => T): T => step();
