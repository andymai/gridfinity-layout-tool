import type { AdapterChange, SyncKind } from './adapters/types';
import { enqueueUnlessNewer } from './outbox';
import type { EnqueueInput } from './outbox';

export interface LocalChange {
  readonly kind: SyncKind;
  readonly change: AdapterChange;
  /** From when on a change that is queued for the item is newer than this one. */
  readonly madeAt: number;
}

export const queueEntry = ({ kind, change }: LocalChange): EnqueueInput => ({
  kind,
  id: change.id,
  modifiedAt: change.modifiedAt,
  op: change.kind,
});

/** The changes of a session that the outbox could not store, the newest of each item. */
export interface UnstoredChanges {
  keep: (changes: readonly LocalChange[]) => void;
  /** Offers them to the outbox again. One that it refuses again stays, and rejects this. */
  queue: (isStopped: () => boolean) => Promise<void>;
}

export function unstoredChanges(): UnstoredChanges {
  const kept = new Map<string, LocalChange>();
  return {
    keep: (changes) => {
      for (const local of changes) kept.set(`${local.kind}:${local.change.id}`, local);
    },
    queue: async (isStopped) => {
      for (const [key, local] of [...kept]) {
        // The outbox belongs to the next session then.
        if (isStopped()) return;
        await enqueueUnlessNewer(queueEntry(local), local.madeAt);
        // A newer change can have failed meanwhile.
        if (kept.get(key) === local) kept.delete(key);
      }
    },
  };
}
