import { getAll } from './outbox';
import { refreshPendingCount } from './pendingCount';
import { pullState } from './pullState';
import { useSyncStatusStore } from './status';
import type { SyncState } from './status';

const OUTBOX_CHANNEL = 'gflt-sync-outbox';
const SENDING_LOCK = 'gflt-sync-sending';
/** How long past its time an upload waits for the tab that queued it. */
const GRACE_MS = 5_000;

/** The status of a tab after it changed the outbox that all tabs share. */
interface OutboxNews {
  readonly state: SyncState;
  readonly error?: string;
}

export interface OtherTabs {
  readonly tell: (news: OutboxNews) => void;
  /** Lets the other tabs see that `sending` runs, however long it takes. */
  readonly noteSending: (sending: Promise<unknown>) => void;
  /**
   * A tab can close before it has sent what it queued, so each tab sends what
   * still waits some time after it was due. An open tab has sent its entry by
   * then, sends it still, or put it off, and its news starts the wait again.
   */
  readonly cover: () => Promise<void>;
  readonly stop: () => void;
}

/** The tab that made a change uploads it. The others show how that goes. */
export function followOtherTabs(
  sendWaiting: () => Promise<void>,
  onError: (error: unknown) => void
): OtherTabs {
  const channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(OUTBOX_CHANNEL);
  const locks = 'locks' in navigator ? navigator.locks : null;
  let coverTimer: ReturnType<typeof setTimeout> | null = null;
  let isStopped = false;

  async function isAnyTabSending(): Promise<boolean> {
    try {
      const held = (await locks?.query())?.held ?? [];
      return held.some(({ name }) => name === SENDING_LOCK);
    } catch {
      // Then the time that has passed has to do, as without locks.
      return false;
    }
  }

  async function sendLeftOver(): Promise<void> {
    if (await isAnyTabSending()) await cover();
    else await sendWaiting();
  }

  async function cover(): Promise<void> {
    const waiting = await getAll();
    if (isStopped) return;
    if (coverTimer !== null) clearTimeout(coverTimer);
    coverTimer = null;
    if (waiting.length === 0) return;
    const dueAt = Math.min(...waiting.map((entry) => entry.nextAttemptAt));
    coverTimer = setTimeout(
      () => {
        coverTimer = null;
        sendLeftOver().catch(onError);
      },
      Math.max(0, dueAt - Date.now()) + GRACE_MS
    );
  }

  async function follow(news: OutboxNews): Promise<void> {
    await refreshPendingCount();
    // A try from here could end the same way and be news again. The next pull
    // that works looks.
    if (news.state !== 'error') await cover();
    // A pull under way reads the outbox and settles the status when it ends.
    if (isStopped || pullState.inFlight) return;
    const status = useSyncStatusStore.getState();
    if (news.state === 'offline') status.reportOffline(news.error);
    else if (news.state === 'error' && news.error !== undefined) status.reportError(news.error);
    else if (status.pendingCount > 0) status.beginSync();
    else status.succeed('push');
  }

  channel?.addEventListener('message', ({ data }: MessageEvent<OutboxNews>) => {
    follow(data).catch(onError);
  });

  return {
    tell: (news) => {
      if (!isStopped) channel?.postMessage(news);
    },
    noteSending: (sending) => {
      // The upload does not wait for the lock, since the page can be about to close.
      locks
        ?.request(SENDING_LOCK, { mode: 'shared' }, () => sending)
        .catch(() => {
          // `sending` reports its own failure, and a refused lock leaves the wait by time.
        });
    },
    cover,
    stop: () => {
      isStopped = true;
      if (coverTimer !== null) clearTimeout(coverTimer);
      channel?.close();
    },
  };
}
