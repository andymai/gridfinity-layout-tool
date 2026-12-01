import { inject } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Whether this run instruments the code for coverage. */
    coverage: boolean;
  }
}

/** How much slower code runs under coverage on a shared CI runner, with room to spare. */
const COVERAGE_SLOWDOWN = 3;

/**
 * A wall-clock budget, in milliseconds, for a smoke check on speed or a slow
 * test's timeout. Under coverage the budget grows: main runs the whole suite
 * instrumented, and a budget sized for a plain run fails there.
 */
export function timeBudget(ms: number): number {
  return inject('coverage') ? ms * COVERAGE_SLOWDOWN : ms;
}
