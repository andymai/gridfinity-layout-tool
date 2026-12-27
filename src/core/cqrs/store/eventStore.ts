/**
 * Event Store — Append-only IndexedDB persistence for domain events.
 *
 * Separate database from the main layout DB to isolate lifecycles.
 * Events are persisted asynchronously (fire-and-forget) — persistence
 * failures are logged but never block the command pipeline.
 */

import type { LayoutId } from '@/core/types';
import type { DomainEvent } from '../events';
import type { CorrelationId } from '../types';
import { eventBus } from '../bus/eventBus';
import { migrateEvent } from '../versioning';
import { enqueueForRetry, setRetryEventStore } from './retryQueue';
import { createLogger } from '@/core/logger';
import { EVENTS_STORE, eventDb } from '@/core/storage/backends/eventDb';
import { isAppDataCleared } from '@/core/storage/dataCleared';

const MAX_EVENTS_PER_AGGREGATE = 10_000;

/** A trim reads every event of the layout, so it makes room for the next 1,000. */
const EVENTS_KEPT_BY_TRIM = 9_000;

export interface EventStoreQuery {
  after?: number;
  before?: number;
  limit?: number;
}

export interface EventStore {
  /** Append events to the store */
  append(events: ReadonlyArray<DomainEvent>): Promise<void>;

  /** Get events for a specific layout aggregate */
  getByAggregate(aggregateId: LayoutId, query?: EventStoreQuery): Promise<DomainEvent[]>;

  /** Get events within a time range */
  getByTimeRange(start: number, end: number): Promise<DomainEvent[]>;

  /** Get all events for a correlation (single command execution) */
  getByCorrelation(correlationId: CorrelationId): Promise<DomainEvent[]>;

  /** Count events, optionally filtered by aggregate */
  count(aggregateId?: LayoutId): Promise<number>;

  /** Evict oldest events for an aggregate, keeping the most recent `keepCount` */
  evict(aggregateId: LayoutId, keepCount?: number): Promise<number>;

  /** Clear all events (for testing) */
  clear(): Promise<void>;
}

/**
 * Return true when two events with the same id represent the same fact.
 * Compares type, aggregateId, version, and payload shape — enough to tell
 * an idempotent retry (byte-identical) from a true id collision (same id,
 * different content) without a full deep-equal.
 */
function eventsMatch(a: DomainEvent, b: DomainEvent): boolean {
  if (a.type !== b.type) return false;
  if (a.meta.aggregateId !== b.meta.aggregateId) return false;
  if (a.meta.version !== b.meta.version) return false;
  return JSON.stringify(a.payload) === JSON.stringify(b.payload);
}

/** `version` starts again on each page load, so it only breaks a tie. */
function byTime(a: DomainEvent, b: DomainEvent): number {
  return a.meta.timestamp - b.meta.timestamp || a.meta.version - b.meta.version;
}

function createEventStore(): EventStore {
  return {
    async append(events) {
      if (events.length === 0 || isAppDataCleared()) return;

      await eventDb.run(async (db) => {
        // Again, because a wipe can start while the connection opens.
        if (isAppDataCleared()) return;
        const tx = db.transaction(EVENTS_STORE, 'readwrite');
        const store = tx.store;

        // Idempotent append-only semantics: if an event with the same id is
        // already persisted (retry-queue replaying after a connection drop
        // that ACKed on disk but rejected the promise), treat it as a no-op
        // instead of failing. But if the persisted event is actually
        // DIFFERENT — a real id collision — surface the problem loudly
        // rather than silently dropping one of the two events. `put` would
        // silently overwrite; plain `add` would mis-classify idempotent
        // retries as failures. Read-then-compare threads that needle.
        //
        // CRITICAL: issue every read up front in one Promise.all instead of
        // awaiting get()/add() per event across loop iterations. Interleaving
        // awaited IDB requests lets WebKit auto-commit the transaction between
        // microtasks, so the next iteration's get() throws "no in-progress
        // transaction". Keeping requests continuously pending holds the tx open.
        const existing = (await Promise.all(events.map((event) => store.get(event.meta.id)))) as (
          | DomainEvent
          | undefined
        )[];

        const writes: Promise<unknown>[] = [];
        const queuedIds = new Set<string>();
        events.forEach((event, i) => {
          const persisted = existing[i];
          if (persisted) {
            if (!eventsMatch(persisted, event)) {
              log.warn(
                'Event id collision: incoming event differs from persisted event with the same id',
                {
                  eventId: event.meta.id,
                  persistedType: persisted.type,
                  incomingType: event.type,
                }
              );
            }
            return;
          }
          // Guard against duplicate ids within a single batch — the up-front
          // reads all saw the pre-batch state, so a second add() of the same id
          // would throw a ConstraintError.
          if (queuedIds.has(event.meta.id)) return;
          queuedIds.add(event.meta.id);
          writes.push(store.add(event));
        });

        await Promise.all(writes);
        await tx.done;
      });
    },

    async getByAggregate(aggregateId, query = {}) {
      const allEvents = await eventDb.run(async (db) => {
        const tx = db.transaction(EVENTS_STORE, 'readonly');
        return (await tx.store.index('byAggregate').getAll(aggregateId)) as DomainEvent[];
      });

      let filtered = allEvents;
      const { after, before } = query;
      if (after !== undefined) {
        filtered = filtered.filter((e) => e.meta.timestamp > after);
      }
      if (before !== undefined) {
        filtered = filtered.filter((e) => e.meta.timestamp < before);
      }

      filtered.sort(byTime);

      if (query.limit !== undefined) {
        filtered = filtered.slice(0, query.limit);
      }

      return filtered.map(migrateEvent);
    },

    async getByTimeRange(start, end) {
      const range = IDBKeyRange.bound(start, end);
      const events = await eventDb.run(async (db) => {
        const tx = db.transaction(EVENTS_STORE, 'readonly');
        return (await tx.store.index('byTimestamp').getAll(range)) as DomainEvent[];
      });
      return events.map(migrateEvent);
    },

    async getByCorrelation(correlationId) {
      const events = await eventDb.run(async (db) => {
        const tx = db.transaction(EVENTS_STORE, 'readonly');
        return (await tx.store.index('byCorrelation').getAll(correlationId)) as DomainEvent[];
      });
      return events.map(migrateEvent);
    },

    async count(aggregateId) {
      return eventDb.run(async (db) => {
        const tx = db.transaction(EVENTS_STORE, 'readonly');
        if (aggregateId) {
          return tx.store.index('byAggregate').count(aggregateId);
        }
        return tx.store.count();
      });
    },

    async evict(aggregateId, keepCount = MAX_EVENTS_PER_AGGREGATE) {
      return eventDb.run(async (db) => {
        const readTx = db.transaction(EVENTS_STORE, 'readonly');
        const allEvents = (await readTx.store
          .index('byAggregate')
          .getAll(aggregateId)) as DomainEvent[];

        if (allEvents.length <= keepCount) return 0;

        allEvents.sort(byTime);
        const toEvict = allEvents.slice(0, allEvents.length - keepCount);

        // Batch the deletes in one Promise.all so the transaction stays alive —
        // awaiting delete() per event across the loop risks the same auto-commit
        // hazard as append().
        const tx = db.transaction(EVENTS_STORE, 'readwrite');
        await Promise.all(toEvict.map((event) => tx.store.delete(event.meta.id)));
        await tx.done;

        return toEvict.length;
      });
    },

    async clear() {
      await eventDb.run((db) => db.clear(EVENTS_STORE));
    },
  };
}

/** Singleton event store */
export const eventStore = createEventStore();

const log = createLogger('EventStore');

/**
 * Subscribe the event store to the event bus for automatic persistence.
 * Call once at app startup when CQRS is enabled.
 *
 * Failed appends are sent to the retry queue for exponential-backoff
 * retry (up to 3 attempts). The command pipeline is never blocked.
 */
export function connectEventStoreToBus(): () => void {
  setRetryEventStore(eventStore);

  // One trim at a time for each layout: the counts of a burst of edits all
  // pass the limit before the first trim deletes anything.
  const trimming = new Set<LayoutId>();

  return eventBus.subscribeAll((event) => {
    void (async () => {
      try {
        await eventStore.append([event]);
      } catch (appendError: unknown) {
        log.warn('Failed to persist event, enqueuing for retry', {
          eventType: event.type,
          eventId: event.meta.id,
          error: appendError instanceof Error ? appendError.message : String(appendError),
        });
        enqueueForRetry(event, appendError);
        return; // Skip eviction if append failed
      }

      // Eviction errors are non-critical — log but don't retry the event
      const { aggregateId } = event.meta;
      try {
        const count = await eventStore.count(aggregateId);
        if (count > MAX_EVENTS_PER_AGGREGATE && !trimming.has(aggregateId)) {
          trimming.add(aggregateId);
          try {
            await eventStore.evict(aggregateId, EVENTS_KEPT_BY_TRIM);
          } finally {
            trimming.delete(aggregateId);
          }
        }
      } catch (evictionError: unknown) {
        log.warn('Event eviction check failed (non-critical)', {
          aggregateId,
          error: evictionError instanceof Error ? evictionError.message : String(evictionError),
        });
      }
    })();
  });
}
