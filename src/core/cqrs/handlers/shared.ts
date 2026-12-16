/**
 * Shared utilities for command handlers.
 */

import type { LayoutId } from '@/core/types';
import { useLibraryStore } from '@/core/store/library';
import { eventId } from '../types';
import type { CommandMeta, EventMeta } from '../types';
import type { DomainEventType } from '../events';
import { CURRENT_EVENT_VERSIONS } from '../versioning';

/** Monotonic version counter per aggregate (resets on page load — fine for client-side) */
const versionCounters = new Map<string, number>();

/** Monotonic event ID counter — prevents collisions in sub-millisecond batch operations */
let eventCounter = 0;

function nextVersion(aggregateId: string): number {
  const current = versionCounters.get(aggregateId) ?? 0;
  const next = current + 1;
  versionCounters.set(aggregateId, next);
  return next;
}

/**
 * Create event metadata from command metadata.
 * Derives aggregateId from the active layout and looks up the current schema version.
 */
export function createEventMeta(commandMeta: CommandMeta, eventType: DomainEventType): EventMeta {
  const aggregateId: LayoutId = useLibraryStore.getState().library.activeLayoutId;
  return {
    id: eventId(`evt_${Date.now()}_${++eventCounter}`),
    timestamp: Date.now(),
    correlationId: commandMeta.correlationId,
    commandId: commandMeta.id,
    aggregateId,
    version: nextVersion(aggregateId),
    schemaVersion: CURRENT_EVENT_VERSIONS[eventType],
  };
}

/** Reset version and event counters (for testing) */
export function resetVersionCounters(): void {
  versionCounters.clear();
  eventCounter = 0;
}
