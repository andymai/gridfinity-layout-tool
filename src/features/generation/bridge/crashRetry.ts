/** One more try for an export whose worker crashed: the bridge has started a new one by then. */
import { getErrorCode } from '@/shared/utils/errors';
import { WorkerResetError } from './bridgeTypes';

export function lostItsWorker(error: unknown): boolean {
  if (error instanceof WorkerResetError) return true;
  const code = getErrorCode(error);
  return code === 'KERNEL_CRASHED' || code === 'OUT_OF_MEMORY';
}

/** Runs an export, and once more when it lost its worker. A second loss goes to the caller. */
export async function runAgainIfCrashed<T>(
  run: () => Promise<T>,
  helps: (error: unknown) => boolean = lostItsWorker
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!helps(error)) throw error;
    return run();
  }
}

/** The bridge itself runs a combined export again after it ran out of memory. */
const helpsCombined = (error: unknown): boolean =>
  lostItsWorker(error) && getErrorCode(error) !== 'OUT_OF_MEMORY';

type AsyncMethods<T> = {
  [K in keyof T as T[K] extends (...args: never[]) => Promise<unknown> ? K : never]: T[K];
};

/** The exports of `bridge`, each of which runs once more when it lost its worker. */
export function withCrashRetry<T extends object>(bridge: T): AsyncMethods<T> {
  return new Proxy<object>(bridge, {
    get(target, name): unknown {
      const method: unknown = Reflect.get(target, name);
      if (typeof method !== 'function') return method;
      return (...args: unknown[]): Promise<unknown> =>
        runAgainIfCrashed(
          () => Promise.resolve(Reflect.apply(method, target, args) as unknown),
          name === 'exportCombined' ? helpsCombined : lostItsWorker
        );
    },
  }) as AsyncMethods<T>;
}
