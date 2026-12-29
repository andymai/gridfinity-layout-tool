import { accountOfPage } from './lastSignedInUser';
import { getAll, markSuccess, rescheduleWithoutAttempt, settleProvisional } from './outbox';
import type { OutboxEntry } from './outbox';
import type { SyncKind } from './adapters/types';

type Write = (op: () => Promise<void>) => Promise<void>;
type AccountTimes = Partial<Record<SyncKind, Partial<Record<string, { modifiedAt: number }>>>>;

/** Longer than the poll interval, so a pull can compare the delete meanwhile. */
const HOLD_MS = 60_000;

const waitingDeletes = async (): Promise<OutboxEntry[]> =>
  (await getAll()).filter((entry) => entry.op === 'delete');

/**
 * Drop each delete that is older than the account's copy, and leave that copy to
 * the merge or the next pull. A delete can wait for weeks, until its account signs
 * in again, and the server compares no times for a DELETE.
 */
export async function dropOutdatedDeletes(account: AccountTimes, write: Write): Promise<void> {
  const userId = accountOfPage();
  await write(() =>
    settleProvisional((entry) => {
      const { waitsFor, ...compared } = entry;
      const copies = account[entry.kind];
      if (waitsFor !== 'comparison' || entry.userId !== userId || !copies) return entry;
      const copy = copies[entry.id];
      return copy !== undefined && copy.modifiedAt > entry.modifiedAt ? null : compared;
    })
  );
  for (const entry of await waitingDeletes()) {
    const copy = account[entry.kind]?.[entry.id];
    if (copy && copy.modifiedAt > entry.modifiedAt) {
      await write(() => markSuccess(entry, entry.modifiedAt));
    }
  }
}

/** Put off each delete from before `mergedAt`, for a merge that has no manifest to compare. */
export async function holdDeletes(mergedAt: number, write: Write): Promise<void> {
  for (const { kind, id, modifiedAt } of await waitingDeletes()) {
    if (modifiedAt < mergedAt) await write(() => rescheduleWithoutAttempt(kind, id, HOLD_MS));
  }
}
