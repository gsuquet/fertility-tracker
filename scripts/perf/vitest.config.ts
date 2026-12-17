import { defineConfig } from 'vitest/config';

/** The performance budgets: in Node, as the Worker runs, without the coverage and the DOM setup. */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['scripts/perf/**/*.test.ts'],
    // One file at a time, so that two measures do not share the CPU
    fileParallelism: false,
  },
});
