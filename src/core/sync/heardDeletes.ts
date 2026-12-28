import { enqueueMany, enqueueUnlessNewer } from '@/core/sync/outbox';
import { queueEntry } from '@/core/sync/localChanges';
import type { LocalChange } from '@/core/sync/localChanges';
import { createLogger } from '@/core/logger';
import type { SyncAdapter, SyncKind } from '@/core/sync/adapters/types';

const log = createLogger('SyncClaim');

interface HeardChange {
  readonly local: LocalChange;
  readonly at: number;
}

export interface HeardDeletes {
  has(kind: SyncKind, id: string): boolean;
  take(): HeardChange[];
  stop(): void;
}

export interface QueueGuard {
  readonly cancelled: boolean;
  write<T>(op: () => Promise<T>): Promise<T>;
}

const keyOf = ({ kind, change }: LocalChange): string => `${kind}:${change.id}`;

export function hearDeletes(
  adapters: Partial<Record<SyncKind, Pick<SyncAdapter, 'subscribe'>>>
): HeardDeletes {
  const waiting = new Map<string, HeardChange>();
  let writing = new Set<string>();
  const unsubscribers = (Object.keys(adapters) as SyncKind[]).map((kind) =>
    adapters[kind]?.subscribe((change) => {
      const local: LocalChange = { kind, change };
      const key = keyOf(local);
      if (change.kind === 'delete' || writing.has(key)) waiting.set(key, { local, at: Date.now() });
      else waiting.delete(key);
    })
  );
  return {
    has: (kind, id) => waiting.get(`${kind}:${id}`)?.local.change.kind === 'delete',
    take: () => {
      const batch = [...waiting.values()];
      waiting.clear();
      writing = new Set(batch.map(({ local }) => keyOf(local)));
      return batch;
    },
    stop: () => {
      for (const off of unsubscribers) off?.();
    },
  };
}

async function queueBatch(batch: readonly HeardChange[]): Promise<void> {
  const saves = batch.filter(({ local }) => local.change.kind === 'put');
  await enqueueMany(saves.map(({ local }) => queueEntry(local)));
  for (const { local, at } of batch) {
    if (local.change.kind === 'delete') await enqueueUnlessNewer(queueEntry(local), at + 1);
  }
}

export async function queueHeardDeletes(heard: HeardDeletes, guard: QueueGuard): Promise<void> {
  for (let batch = heard.take(); batch.length > 0; batch = heard.take()) {
    try {
      await guard.write(() => queueBatch(batch));
    } catch (error: unknown) {
      if (!guard.cancelled) {
        log.warn('A delete made during the claim was not queued', { error: String(error) });
      }
      return;
    }
  }
}
