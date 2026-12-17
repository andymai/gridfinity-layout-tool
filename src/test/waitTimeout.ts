/**
 * How long a test waits for a condition. A wait ends as soon as the condition
 * holds, so the time only counts on a busy machine, where a chunk that loads on
 * demand can take longer than the second that the libraries give it.
 */
export const WAIT_TIMEOUT_MS = 15_000;
