export interface LazyCalls<M> {
  /** Runs `run` with the module. The first call starts the load. */
  readonly call: (run: (module: M) => void) => void;
  /** As `call`, but it does nothing while no call asked for the module. */
  readonly callIfStarted: (run: (module: M) => void) => void;
}

/**
 * Calls into a module that loads on first use. A loaded module runs each call
 * at once, so a caller can count on the result in its next line. Calls made
 * during the load run after it, in the order called. A load that failed drops
 * the calls that waited, and the next call loads again.
 */
export function lazyCalls<M extends object>(load: () => Promise<M>): LazyCalls<M> {
  let loaded: M | null = null;
  let waiting: ((module: M) => void)[] | null = null;
  const send = (run: (module: M) => void, starts: boolean): void => {
    if (loaded !== null) {
      run(loaded);
      return;
    }
    if (waiting !== null) {
      waiting.push(run);
      return;
    }
    if (!starts) return;
    const queue = [run];
    waiting = queue;
    void load().then(
      (module) => {
        loaded = module;
        waiting = null;
        for (const each of queue) each(module);
      },
      () => {
        waiting = null;
      }
    );
  };
  return {
    call: (run) => send(run, true),
    callIfStarted: (run) => send(run, false),
  };
}
