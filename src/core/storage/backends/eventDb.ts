/**
 * The database of the event log. `core/cqrs` fills it. It is here because a
 * wipe empties it, and storage may not depend on the command pipeline.
 */

import { createLogger } from '@/core/logger';
import { createDbAccessor } from './openSingleton';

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

/**
 * Empties the log, which holds every edit to every layout. The connection
 * stays open, so a delete of the database would wait for this tab to close.
 * A log that stays must not fail a wipe that removed the rest.
 */
export async function clearEventLog(): Promise<void> {
  try {
    await eventDb.run((db) => db.clear(EVENTS_STORE));
  } catch (error: unknown) {
    log.warn('The event log was not cleared', { error: String(error) });
  }
}
