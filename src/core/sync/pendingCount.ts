import { getAll } from './outbox';
import { isKindServed } from './servedKinds';
import { sharedRead } from './sharedRead';
import { useSyncStatusStore } from './status';

async function readPendingCount(): Promise<void> {
  const all = await getAll();
  useSyncStatusStore
    .getState()
    .setPendingCount(all.filter((e) => !e.isProvisional && isKindServed(e.kind)).length);
}

/**
 * Brings `pendingCount` up to the outbox. Every open tab shares the outbox, so
 * another tab can have changed it. A burst of writes, local or pushed, shares
 * its reads.
 */
export const refreshPendingCount = sharedRead(readPendingCount);
