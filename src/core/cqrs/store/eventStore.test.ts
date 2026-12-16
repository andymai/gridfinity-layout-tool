/**
 * Tests for the event store's append behavior.
 *
 * Critical invariant: `append` must be idempotent for retries. When the retry
 * queue re-appends an event whose original write actually landed in IndexedDB
 * (but whose promise rejected due to a connection drop), the second write
 * MUST NOT throw — otherwise the retry queue drops the event silently.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { connectEventStoreToBus, eventStore } from './eventStore';
import { clearEventLog, eventLogGeneration, holdEventLog } from './eventDb';
import { _processRetries, clearRetryQueue, getPendingRetryCount } from './retryQueue';
import { eventBus } from '../bus/eventBus';
import type { DomainEvent } from '../events';
import { eventId, correlationId, commandId } from '../types';
import { binId, categoryId, gridUnits, heightUnits, layerId, layoutId } from '@/core/types';
import type { Bin } from '@/core/types';

function makeBin(overrides: Partial<Bin> = {}): Bin {
  return {
    id: binId('bin_1'),
    layerId: layerId('layer_1'),
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    height: heightUnits(3),
    category: categoryId('cat_1'),
    label: '',
    notes: '',
    ...overrides,
  };
}

function makeEvent(id = 'evt_test'): Extract<DomainEvent, { type: 'bin.added' }> {
  return {
    type: 'bin.added',
    payload: { bin: makeBin() },
    meta: {
      id: eventId(id),
      timestamp: Date.now(),
      correlationId: correlationId('cor_1'),
      commandId: commandId('cmd_1'),
      aggregateId: layoutId('layout_1'),
      version: 1,
      schemaVersion: 1,
    },
  };
}

describe('eventStore.append', () => {
  beforeEach(async () => {
    await eventStore.clear();
  });

  it('drops an event for as long as anything holds the log', async () => {
    const release = holdEventLog();
    const releaseOther = holdEventLog();
    releaseOther();
    releaseOther();
    await eventStore.append([makeEvent('evt_held')]);
    expect(await eventStore.count()).toBe(0);

    release();
    await eventStore.append([makeEvent('evt_after')]);
    expect(await eventStore.count()).toBe(1);
  });

  it('is idempotent when the same event id is appended twice', async () => {
    const event = makeEvent('evt_duplicate');

    await eventStore.append([event]);
    // Must NOT throw — a retry of an already-persisted event would otherwise
    // hit a ConstraintError on the `meta.id` keyPath and the retry queue
    // would misclassify it as a transient failure.
    await expect(eventStore.append([event])).resolves.toBeUndefined();

    expect(await eventStore.count(event.meta.aggregateId)).toBe(1);
  });

  it('persists every event in a multi-event batch without dropping any', async () => {
    // Guards the transaction-lifetime fix: a batch must not interleave awaited
    // get()/add() per event (which lets WebKit auto-commit the tx mid-loop and
    // drop the rest). All three must land.
    const events = [makeEvent('evt_batch_1'), makeEvent('evt_batch_2'), makeEvent('evt_batch_3')];

    await eventStore.append(events);

    expect(await eventStore.count(events[0].meta.aggregateId)).toBe(3);
  });

  it('dedupes duplicate ids within a single batch', async () => {
    // The up-front reads all see the pre-batch state, so a naive second add()
    // of the same id would throw a ConstraintError — the batch must dedupe.
    const dup = makeEvent('evt_dup_batch');

    await expect(eventStore.append([dup, dup])).resolves.toBeUndefined();

    expect(await eventStore.count(dup.meta.aggregateId)).toBe(1);
  });

  it('persists a new event and reads it back by aggregate', async () => {
    const event = makeEvent('evt_new');
    await eventStore.append([event]);

    const events = await eventStore.getByAggregate(event.meta.aggregateId);
    expect(events).toHaveLength(1);
    expect(events[0].meta.id).toBe(event.meta.id);
  });

  it('logs a warning when a different event collides with a persisted id', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const original = makeEvent('evt_collision');
    await eventStore.append([original]);

    // Same id, different payload — a true collision, NOT an idempotent retry.
    const collider: DomainEvent = {
      ...original,
      payload: { bin: makeBin({ label: 'a different bin' }) },
    };

    await eventStore.append([collider]);

    // Surface the collision loudly. The first event stays — we don't want
    // silent overwrite, which would mask a real bug.
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Event id collision'),
      expect.objectContaining({ eventId: 'evt_collision' })
    );
    const events = await eventStore.getByAggregate(original.meta.aggregateId);
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual(original.payload);

    warnSpy.mockRestore();
  });
});

describe('an edit from before a wipe', () => {
  let disconnect: () => void;
  beforeEach(async () => {
    await eventStore.clear();
    disconnect = connectEventStoreToBus();
  });
  afterEach(() => {
    disconnect();
    clearRetryQueue();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('is not written by a retry that was waiting', async () => {
    vi.spyOn(eventStore, 'append').mockRejectedValueOnce(new Error('connection lost'));
    const event = makeEvent('evt_waiting');
    eventBus.publish(event);
    await vi.waitFor(() => expect(getPendingRetryCount()).toBe(1));

    await clearEventLog();
    vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ['Date'] });
    await _processRetries();

    expect(getPendingRetryCount()).toBe(0);
    expect(await eventStore.count(event.meta.aggregateId)).toBe(0);
  });

  it('is not queued when its save fails after the wipe', async () => {
    let fail: (error: Error) => void = () => undefined;
    vi.spyOn(eventStore, 'append').mockReturnValueOnce(
      new Promise<void>((_resolve, reject) => {
        fail = reject;
      })
    );
    eventBus.publish(makeEvent('evt_in_flight'));

    await clearEventLog();
    fail(new Error('connection lost'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(getPendingRetryCount()).toBe(0);
  });

  it('is not written by a retry after a wipe in another tab', async () => {
    vi.spyOn(eventStore, 'append').mockRejectedValueOnce(new Error('connection lost'));
    const event = makeEvent('evt_other_tab');
    eventBus.publish(event);
    await vi.waitFor(() => expect(getPendingRetryCount()).toBe(1));

    const generation = eventLogGeneration();
    const otherTab = new BroadcastChannel('gridfinity-event-log-cleared');
    otherTab.postMessage('cleared');
    await vi.waitFor(() => expect(eventLogGeneration()).toBeGreaterThan(generation));
    otherTab.close();
    vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ['Date'] });
    await _processRetries();

    expect(getPendingRetryCount()).toBe(0);
    expect(await eventStore.count(event.meta.aggregateId)).toBe(0);
  });

  it('is not made in a tab that still shows what another tab wiped', async () => {
    const generation = eventLogGeneration();
    const otherTab = new BroadcastChannel('gridfinity-event-log-cleared');
    otherTab.postMessage('cleared');
    await vi.waitFor(() => expect(eventLogGeneration()).toBeGreaterThan(generation));
    otherTab.close();

    await eventStore.append([makeEvent('evt_still_open')]);
    expect(await eventStore.count()).toBe(0);
  });

  it('is announced to the other tabs', async () => {
    const otherTab = new BroadcastChannel('gridfinity-event-log-cleared');
    const heard = new Promise((resolve) => {
      otherTab.onmessage = resolve;
    });
    await clearEventLog();
    await heard;
    otherTab.close();
  });

  it('does not hold back the edits that follow', async () => {
    await clearEventLog();
    const event = makeEvent('evt_after');
    eventBus.publish(event);
    await vi.waitFor(async () => {
      expect(await eventStore.count(event.meta.aggregateId)).toBe(1);
    });
  });
});
