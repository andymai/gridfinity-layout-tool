import { inject } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Whether this run instruments the code for coverage. */
    coverage: boolean;
  }
}

/** How much slower a tight loop runs under coverage, with room to spare. */
const COVERAGE_SLOWDOWN = 10;

/**
 * A limit, in milliseconds, for a check on speed or a slow test's timeout.
 * Under coverage the limit grows: main runs the whole suite instrumented, and a
 * limit sized for a plain run fails there.
 */
export function timeBudget(ms: number): number {
  return inject('coverage') ? ms * COVERAGE_SLOWDOWN : ms;
}

/**
 * How long this thread has been at work, in milliseconds, for a check on speed.
 * A clock also counts the time that other tests and programs take from it.
 */
export function cpuTimeMs(): number {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}
