import { vi } from 'vitest';

type Queued = () => [Error | null, unknown];

/**
 * The part of Redis that the sync index uses, in memory. `userIndex.integration`
 * runs the real scripts.
 */
export function createSyncRedis() {
  const store = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();

  const set = (key: string, value: string): 'OK' => {
    store.set(key, value);
    return 'OK';
  };
  const hget = (key: string, field: string): string | null => hashes.get(key)?.get(field) ?? null;
  const hset = (key: string, field: string, value: string): number => {
    const hash = hashes.get(key) ?? new Map<string, string>();
    const added = hash.has(field) ? 0 : 1;
    hash.set(field, value);
    hashes.set(key, hash);
    return added;
  };

  /** One argument is a raise of the index time. Pairs are a sweep of unchanged tombstones. */
  const runScript = (key: string, args: readonly string[]): number => {
    if (args.length === 1) {
      set(key, String(Math.max(Number(args[0]), Number(store.get(key) ?? 0) + 1)));
      return 1;
    }
    for (let at = 0; at < args.length; at += 2) {
      if (hget(key, args[at]) === args[at + 1]) hashes.get(key)?.delete(args[at]);
    }
    return 1;
  };

  const writeIfSame = (index: string, updatedAt: string, args: readonly string[]): number => {
    const [id, modifiedAt, deletedAt, entry, now] = args;
    const raw = hget(index, id);
    if ((raw === null) !== (modifiedAt === '')) return 0;
    if (raw !== null) {
      try {
        const stored = JSON.parse(raw) as { modifiedAt: number; deletedAt?: number };
        if (stored.modifiedAt !== Number(modifiedAt)) return 0;
        if ((stored.deletedAt ?? -1) !== Number(deletedAt)) return 0;
      } catch {
        return 0;
      }
    }
    hset(index, id, entry);
    return runScript(updatedAt, [now]);
  };

  const releaseLock = (key: string, token: string): number =>
    store.get(key) === token && store.delete(key) ? 1 : 0;

  const pipeline = () => {
    const queue: Queued[] = [];
    const pipe = {
      set: (key: string, value: string) => {
        queue.push(() => [null, set(key, value)]);
        return pipe;
      },
      hset: (key: string, field: string, value: string) => {
        queue.push(() => [null, hset(key, field, value)]);
        return pipe;
      },
      eval: (_script: string, _keys: number, key: string, ...args: string[]) => {
        queue.push(() => [null, runScript(key, args)]);
        return pipe;
      },
      exec: vi.fn(() => Promise.resolve(queue.map((run) => run()))),
    };
    return pipe;
  };

  return {
    store,
    hashes,
    reset: (): void => {
      store.clear();
      hashes.clear();
    },
    get: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    set: vi.fn((key: string, value: string, ...mode: unknown[]) =>
      Promise.resolve(mode.includes('NX') && store.has(key) ? null : set(key, value))
    ),
    hget: vi.fn((key: string, field: string) => Promise.resolve(hget(key, field))),
    hset: vi.fn((key: string, field: string, value: string) =>
      Promise.resolve(hset(key, field, value))
    ),
    hmget: vi.fn((key: string, ...fields: string[]) =>
      Promise.resolve(fields.map((one) => hget(key, one)))
    ),
    hgetall: vi.fn((key: string) => Promise.resolve(Object.fromEntries(hashes.get(key) ?? []))),
    hdel: vi.fn((key: string, field: string) => {
      const removed = hashes.get(key)?.delete(field) === true;
      if (hashes.get(key)?.size === 0) hashes.delete(key);
      return Promise.resolve(removed ? 1 : 0);
    }),
    del: vi.fn((key: string) => Promise.resolve(store.delete(key) || hashes.delete(key) ? 1 : 0)),
    exists: vi.fn((key: string) => Promise.resolve(store.has(key) || hashes.has(key) ? 1 : 0)),
    eval: vi.fn((_script: string, keys: number, ...rest: string[]) =>
      Promise.resolve(
        keys === 2 ? writeIfSame(rest[0], rest[1], rest.slice(2)) : releaseLock(rest[0], rest[1])
      )
    ),
    pipeline: vi.fn(pipeline),
  };
}
