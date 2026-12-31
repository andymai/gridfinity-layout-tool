export const SLOW = Symbol('slow');

/** `work`, or `SLOW` when it has not settled after `ms`. The work itself goes on. */
export function within<T>(work: Promise<T>, ms: number): Promise<T | typeof SLOW> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<typeof SLOW>((resolve) => {
    timer = setTimeout(() => resolve(SLOW), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}
