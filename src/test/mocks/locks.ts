interface FakeLock {
  readonly name: string;
}

/** The browser's lock manager: one holder for each name, the others in turn. */
export function fakeLocks() {
  const held: (FakeLock & { readonly lose: () => void })[] = [];
  const turns = new Map<string, Promise<unknown>>();

  const hold = (name: string, run: (lock: FakeLock) => Promise<unknown>): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const lose = (): void => reject(new DOMException('The lock was stolen', 'AbortError'));
      const lock = { name, lose };
      held.push(lock);
      const giveBack = (): void => {
        if (held.includes(lock)) held.splice(held.indexOf(lock), 1);
      };
      run(lock).finally(giveBack).then(resolve, reject);
    });

  const request = (name: string, ...rest: unknown[]): Promise<unknown> => {
    const run = rest.at(-1) as (lock: FakeLock) => Promise<unknown>;
    const { steal = false, signal } = rest.length > 1 ? (rest[0] as LockOptions) : {};
    if (steal) {
      const stolen = held.filter((lock) => lock.name === name);
      for (const lock of stolen) {
        held.splice(held.indexOf(lock), 1);
        lock.lose();
      }
    }
    const before = steal ? Promise.resolve() : (turns.get(name) ?? Promise.resolve());
    const aborted = new Promise<never>((_resolve, reject) => {
      signal?.addEventListener('abort', () => {
        reject(new DOMException('The request was aborted', 'AbortError'));
      });
    });
    const turn = Promise.race([before, aborted]).then(() => hold(name, run));
    turns.set(name, Promise.allSettled([before, turn]));
    return turn;
  };

  return { held, request, query: () => Promise.resolve({ held }) };
}
