import { createLogger } from '@/core/logger';
import { isOfOtherTab } from '@/core/store/library';
import type { SyncAdapter, SyncAdapters, SyncKind } from '@/core/sync/adapters/types';
import { accountOfPage } from '@/core/sync/lastSignedInUser';
import { queueEntry } from '@/core/sync/localChanges';
import type { LocalChange } from '@/core/sync/localChanges';
import { noteProvisional, settleProvisional } from '@/core/sync/outbox';
import type { ProvisionalChange } from '@/core/sync/outbox';

const log = createLogger('ProvisionalDeletes');

async function warnOnFailure(write: Promise<void>): Promise<void> {
  try {
    await write;
  } catch (error: unknown) {
    log.warn('The outbox did not take a change', { error: String(error) });
  }
}

export function queueProvisionalDeletes(adapters: SyncAdapters): () => void {
  const batch: ProvisionalChange[] = [];
  const flush = (): void => {
    if (batch.length > 0) void warnOnFailure(noteProvisional(batch.splice(0)));
  };
  const queue = (local: LocalChange): void => {
    const userId = accountOfPage();
    // The tab that deleted the item queues that itself. A layout that is lost goes
    // from the list of each tab too, and nobody deleted it.
    if (userId === null || isOfOtherTab(local.change.id)) return;
    batch.push({ input: queueEntry(local), userId });
    if (batch.length === 1) queueMicrotask(flush);
  };
  const stops = (Object.entries(adapters) as [SyncKind, SyncAdapter][]).map(
    ([kind, adapter]) =>
      adapter.subscribeSignedOut?.((change) => queue({ kind, change })) ??
      adapter.subscribe((change) => queue({ kind, change }))
  );
  return () => {
    for (const stop of stops) stop();
    flush();
  };
}

export function settleProvisionalDeletes(userId: string | null): Promise<void> {
  return warnOnFailure(settleProvisional(userId));
}
