/** One more try for an export whose worker crashed: the bridge has started a new one by then. */
import { getErrorCode } from '@/shared/utils/errors';
import { WorkerCrashedError, WorkerResetError } from './bridgeTypes';

export function lostItsWorker(error: unknown): boolean {
  if (error instanceof WorkerResetError || error instanceof WorkerCrashedError) return true;
  const code = getErrorCode(error);
  return code === 'KERNEL_CRASHED' || code === 'OUT_OF_MEMORY';
}

interface PreviewHold {
  holdPreview?(holder: object): void;
  resumePreview?(holder: object): void;
}

/**
 * Runs an export, and once more when it lost its worker. A second loss goes to the caller.
 * The preview of `bridge` waits for the second try: behind a long export it would time out
 * and reset the worker under it.
 */
export async function runAgainIfCrashed<T>(
  run: () => Promise<T>,
  bridge: PreviewHold = {}
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!lostItsWorker(error)) throw error;
    const holder = {};
    bridge.holdPreview?.(holder);
    try {
      return await run();
    } finally {
      bridge.resumePreview?.(holder);
    }
  }
}

type AsyncMethods<T> = {
  [K in keyof T as T[K] extends (...args: never[]) => Promise<unknown> ? K : never]: T[K];
};

/**
 * The exports of `bridge`, each of which runs once more when it lost its worker.
 * The bridge itself does so for a combined export, which can run again in part.
 */
export function withCrashRetry<T extends object>(bridge: T): AsyncMethods<T> {
  return new Proxy<object>(bridge, {
    get(target, name): unknown {
      const method: unknown = Reflect.get(target, name);
      if (typeof method !== 'function') return method;
      if (name === 'exportCombined') {
        return (params: unknown, format: unknown, options?: object): unknown =>
          Reflect.apply(method, target, [params, format, { ...options, rerunAfterCrash: true }]);
      }
      return (...args: unknown[]): Promise<unknown> =>
        runAgainIfCrashed(
          () => Promise.resolve(Reflect.apply(method, target, args) as unknown),
          target
        );
    },
  }) as AsyncMethods<T>;
}
