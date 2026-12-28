import type { AdapterChange, SyncKind } from './adapters/types';
import { enqueueUnlessNewer, newEntry } from './outbox';
import type { EnqueueInput, OutboxEntry } from './outbox';

export interface LocalChange {
  readonly kind: SyncKind;
  readonly change: AdapterChange;
  readonly account?: string;
}

export const queueEntry = ({ kind, change, account }: LocalChange): EnqueueInput => ({
  kind,
  id: change.id,
  modifiedAt: change.modifiedAt,
  op: change.kind,
  ...(account === undefined ? {} : { account }),
});

/** The saves of a session that the outbox could not store, one for each item. */
export interface UnstoredSaves {
  /**
   * Takes the changes before their write to the outbox, and gives the function
   * to call once it has them. The calls then tell which change of an item came
   * last, which two times cannot when they are equal.
   *
   * `at` is the time of the changes. A deletion is not kept: one that is sent
   * late can remove a copy that another tab brought back since. A save cannot do
   * harm, because its push reads the item when it sends.
   */
  keep: (changes: readonly LocalChange[], at: number) => () => void;
  has: (entry: OutboxEntry) => boolean;
  /** As the outbox would hold them. */
  entries: () => OutboxEntry[];
  /** Offers them all to the outbox again. One that it refuses again stays, and rejects this. */
  queue: (isStopped: () => boolean) => Promise<void>;
}

export function unstoredSaves(): UnstoredSaves {
  const kept = new Map<string, OutboxEntry>();
  const isKept = (entry: OutboxEntry): boolean => kept.get(entry.key) === entry;
  const drop = (entry: OutboxEntry): void => {
    if (isKept(entry)) kept.delete(entry.key);
  };
  return {
    keep: (changes, at) => {
      const entries = changes.map((local) => newEntry(queueEntry(local), at));
      for (const entry of entries) {
        if (entry.op === 'put') kept.set(entry.key, entry);
        else kept.delete(entry.key);
      }
      return () => entries.forEach(drop);
    },
    has: ({ key }) => kept.has(key),
    entries: () => [...kept.values()],
    queue: async (isStopped) => {
      let refusal: { readonly error: unknown } | null = null;
      for (const entry of [...kept.values()]) {
        if (!isKept(entry)) continue;
        // The outbox belongs to the next session then.
        if (isStopped()) return;
        try {
          // Only one that was queued after this moment is newer whatever its time.
          await enqueueUnlessNewer(entry, entry.enqueuedAt + 1);
          drop(entry);
        } catch (error: unknown) {
          refusal ??= { error };
        }
      }
      if (refusal !== null) throw refusal.error;
    },
  };
}
