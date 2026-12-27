import type { AdapterChange, SyncAdapters, SyncKind } from './adapters/types';
import { enqueueOver, getEntry, newEntry } from './outbox';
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

/** The changes of a session that the outbox could not store, the newest of each item. */
export interface UnstoredChanges {
  keep: (changes: readonly LocalChange[]) => void;
  /** As the outbox would hold them. */
  entries: () => OutboxEntry[];
  /** Offers them to the outbox again. One that it refuses again stays, and rejects this. */
  queue: (adapters: SyncAdapters, isStopped: () => boolean) => Promise<void>;
}

/**
 * Another tab can have changed the item since, and its entry can be sent and
 * gone by now. So what is on this device decides, and no time does.
 */
async function isOutdated(
  { kind, change }: LocalChange,
  queued: OutboxEntry | undefined,
  adapters: SyncAdapters
): Promise<boolean> {
  if (change.kind === 'put' && queued?.op !== 'delete') return false;
  const isHere = (await adapters[kind].get(change.id)) !== null;
  return isHere !== (change.kind === 'put');
}

export function unstoredChanges(): UnstoredChanges {
  const kept = new Map<string, LocalChange>();
  return {
    keep: (changes) => {
      for (const local of changes) kept.set(`${local.kind}:${local.change.id}`, local);
    },
    entries: () => [...kept.values()].map((local) => newEntry(queueEntry(local), Date.now())),
    queue: async (adapters, isStopped) => {
      for (const [key, local] of [...kept]) {
        const queued = await getEntry(local.kind, local.change.id);
        const outdated = await isOutdated(local, queued, adapters);
        // The outbox belongs to the next session then.
        if (isStopped()) return;
        const isNewest = (): boolean => kept.get(key) === local;
        if (!isNewest()) continue;
        if (!outdated) await enqueueOver(queued, queueEntry(local));
        if (isNewest()) kept.delete(key);
      }
    },
  };
}
