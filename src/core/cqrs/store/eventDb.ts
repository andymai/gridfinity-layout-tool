/**
 * The event log's database, apart from the store that fills it: the paths that
 * clear a person's data reach it without the command pipeline.
 */

import { createLogger } from '@/core/logger';
import { createDbAccessor } from '@/core/storage/backends/openSingleton';

const log = createLogger('EventDb');

export const EVENTS_STORE = 'events';

export const eventDb = createDbAccessor({
  name: 'gridfinity-events-db',
  version: 1,
  upgrade(db) {
    if (!db.objectStoreNames.contains(EVENTS_STORE)) {
      const store = db.createObjectStore(EVENTS_STORE, { keyPath: 'meta.id' });
      store.createIndex('byAggregate', 'meta.aggregateId', { unique: false });
      store.createIndex('byTimestamp', 'meta.timestamp', { unique: false });
      store.createIndex('byCorrelation', 'meta.correlationId', { unique: false });
    }
  },
});

let generation = 0;
/** One object for both directions, because a channel does not hear itself. */
let clearsChannel: BroadcastChannel | null = null;

/**
 * Rises with each clear. An edit from an earlier generation must not be
 * written any more, or a late save brings back what the person wiped.
 */
export function eventLogGeneration(): number {
  return generation;
}

let holds = 0;

export function isEventLogHeld(): boolean {
  return holds > 0;
}

/**
 * Drops every edit made until the release. The open layout stays editable while
 * a wipe runs, so an edit made after its clear would be logged again.
 */
export function holdEventLog(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
  };
}

/**
 * Hears of a wipe in another tab. This tab still shows what was wiped, so its
 * retries and edits would fill the shared log again until it reloads.
 */
export function joinClearsChannel(): () => void {
  try {
    const channel = new BroadcastChannel('gridfinity-event-log-cleared');
    let release: (() => void) | null = null;
    channel.onmessage = () => {
      generation += 1;
      release ??= holdEventLog();
    };
    clearsChannel = channel;
    return () => {
      channel.close();
      release?.();
      if (clearsChannel === channel) clearsChannel = null;
    };
  } catch {
    return () => {};
  }
}

/**
 * Empties the log, which holds every edit to every layout. The connection
 * stays open, so a delete of the database would wait for this tab to close.
 */
export async function clearEventLog(): Promise<void> {
  generation += 1;
  clearsChannel?.postMessage('cleared');
  await eventDb.run((db) => db.clear(EVENTS_STORE));
}

/** For a wipe with more to do: a log that stays must not stop the rest. */
export async function clearEventLogBestEffort(): Promise<void> {
  try {
    await clearEventLog();
  } catch (error: unknown) {
    log.warn('The event log was not cleared', { error: String(error) });
  }
}
