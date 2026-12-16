/**
 * The event log's database, apart from the store that fills it: the paths that
 * clear a person's data reach it without the command pipeline.
 */

import { createDbAccessor } from '@/core/storage/backends/openSingleton';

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
 */
export async function clearEventLog(): Promise<void> {
  await eventDb.run((db) => db.clear(EVENTS_STORE));
}
