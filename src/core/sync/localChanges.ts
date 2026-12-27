import type { AdapterChange, SyncKind } from './adapters/types';
import { enqueueUnlessNewer, newEntry } from './outbox';
import type { EnqueueInput, OutboxEntry } from './outbox';

export interface LocalChange {
  readonly kind: SyncKind;
  readonly change: AdapterChange;
}

export const queueEntry = ({ kind, change }: LocalChange): EnqueueInput => ({
  kind,
  id: change.id,
  modifiedAt: change.modifiedAt,
  op: change.kind,
});

/** The saves of a session that the outbox could not store, one for each item. */
export interface UnstoredSaves {
  /**
   * `at` is the time of the changes. A deletion is not kept: one that is sent
   * late can remove a copy that another tab brought back since. A save cannot do
   * harm, because its push reads the item when it sends.
   */
  keep: (changes: readonly LocalChange[], at: number) => void;
  has: (entry: OutboxEntry) => boolean;
  /** As the outbox would hold them. */
  entries: () => OutboxEntry[];
  /** Offers them to the outbox again. One that it refuses again stays, and rejects this. */
  queue: (isStopped: () => boolean) => Promise<void>;
}

export function unstoredSaves(): UnstoredSaves {
  const kept = new Map<string, OutboxEntry>();
  return {
    keep: (changes, at) => {
      for (const local of changes) {
        const entry = newEntry(queueEntry(local), at);
        if (entry.op === 'put') kept.set(entry.key, entry);
        else kept.delete(entry.key);
      }
    },
    has: ({ key }) => kept.has(key),
    entries: () => [...kept.values()],
    queue: async (isStopped) => {
      for (const entry of [...kept.values()]) {
        const isWaiting = (): boolean => kept.get(entry.key) === entry;
        if (!isWaiting()) continue;
        // The outbox belongs to the next session then.
        if (isStopped()) return;
        // Only one that was queued after this moment is newer whatever its time.
        await enqueueUnlessNewer(entry, entry.enqueuedAt + 1);
        if (isWaiting()) kept.delete(entry.key);
      }
    },
  };
}
