import { createLogger } from '@/core/logger';
import { isOfOtherTab } from '@/core/store/library';
import type { SyncAdapter, SyncAdapters, SyncKind } from '@/core/sync/adapters/types';
import { accountOfPage, readLastSignedInUserId } from '@/core/sync/lastSignedInUser';
import { queueEntry } from '@/core/sync/localChanges';
import type { LocalChange } from '@/core/sync/localChanges';
import { noteProvisional, settleProvisional } from '@/core/sync/outbox';
import type { EnqueueInput, ProvisionalWait } from '@/core/sync/outbox';

const log = createLogger('ProvisionalDeletes');

const warnOnFailure = (write: Promise<void>): Promise<void> =>
  write.catch((error: unknown) => {
    log.warn('The outbox did not take a change', { error: String(error) });
  });

export function queueProvisionalDeletes(
  adapters: SyncAdapters,
  firstWait: ProvisionalWait
): () => void {
  // Another tab can note a later account while this page shows the data of this one.
  const userId = accountOfPage();
  if (userId === null) return () => undefined;
  const batch: EnqueueInput[] = [];
  const flush = (): void => {
    const changes = batch.splice(0);
    if (changes.length === 0 || readLastSignedInUserId() === null) return;
    void warnOnFailure(noteProvisional(changes, userId, firstWait));
  };
  const queue = (local: LocalChange): void => {
    // The tab that deleted the item queues that itself. A layout that is lost goes
    // from the list of each tab too, and nobody deleted it.
    if (isOfOtherTab(local.change.id)) return;
    batch.push(queueEntry(local));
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
  return warnOnFailure(
    settleProvisional((entry) => {
      if (entry.waitsFor === 'comparison') return entry;
      return userId === null || entry.userId === userId
        ? { ...entry, waitsFor: 'comparison' }
        : null;
    })
  );
}
