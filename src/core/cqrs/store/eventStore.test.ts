/**
 * Tests for the event store's append, order and trim behavior.
 *
 * Critical invariant: `append` must be idempotent for retries. When the retry
 * queue re-appends an event whose original write actually landed in IndexedDB
 * (but whose promise rejected due to a connection drop), the second write
 * MUST NOT throw — otherwise the retry queue drops the event silently.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { connectEventStoreToBus, eventStore } from './eventStore';
import { _processRetries, clearRetryQueue, getPendingRetryCount } from './retryQueue';
import { eventBus } from '../bus/eventBus';
import { eventDb } from '@/core/storage/backends/eventDb';
import { _resetAppDataCleared, beginDataClear } from '@/core/storage/dataCleared';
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

/** Event `n` of a session. The version counter starts at 1 in each session. */
function sessionEvent(session: string, startedAt: number, n: number): DomainEvent {
  const event = makeEvent(`evt_${session}_${String(n)}`);
  return { ...event, meta: { ...event.meta, timestamp: startedAt + n, version: n } };
}

describe('the order of events from more than one session', () => {
  const layout = layoutId('layout_1');
  const oldSession = [1, 2, 3, 4, 5].map((n) => sessionEvent('old', 1_000, n));
  const newSession = [1, 2, 3].map((n) => sessionEvent('new', 2_000, n));

  beforeEach(async () => {
    await eventStore.clear();
    await eventStore.append([...newSession, ...oldSession]);
  });

  async function storedIds(): Promise<string[]> {
    return (await eventStore.getByAggregate(layout)).map((event) => event.meta.id);
  }

  it('reads the events of a layout in time order', async () => {
    expect(await storedIds()).toEqual([
      'evt_old_1',
      'evt_old_2',
      'evt_old_3',
      'evt_old_4',
      'evt_old_5',
      'evt_new_1',
      'evt_new_2',
      'evt_new_3',
    ]);
  });

  it('orders events of the same millisecond by version', async () => {
    await eventStore.clear();
    // The ids sort the other way, which is the order the index returns.
    const at = (id: string, version: number): DomainEvent => {
      const event = makeEvent(id);
      return { ...event, meta: { ...event.meta, timestamp: 1_000, version } };
    };
    await eventStore.append([at('evt_a', 2), at('evt_b', 1)]);

    expect(await storedIds()).toEqual(['evt_b', 'evt_a']);
  });

  it('keeps the newest events in a trim', async () => {
    expect(await eventStore.evict(layout, 4)).toBe(4);

    expect(await storedIds()).toEqual(['evt_old_5', 'evt_new_1', 'evt_new_2', 'evt_new_3']);
  });
});

describe('a log that passes its limit', () => {
  let disconnect: () => void;
  beforeEach(async () => {
    await eventStore.clear();
    disconnect = connectEventStoreToBus();
  });
  afterEach(async () => {
    disconnect();
    clearRetryQueue();
    vi.restoreAllMocks();
    await eventStore.clear();
  });

  it('is trimmed once for 50 edits, and has room for more after it', async () => {
    const layout = layoutId('layout_1');
    await eventStore.append(
      Array.from({ length: 10_000 }, (_, i) => sessionEvent('old', 1_000, i + 1))
    );
    const count = vi.spyOn(eventStore, 'count');
    const evict = vi.spyOn(eventStore, 'evict');

    for (let n = 1; n <= 50; n++) eventBus.publish(sessionEvent('new', 100_000, n));
    await vi.waitFor(() => expect(count).toHaveBeenCalledTimes(50), { timeout: 10_000 });
    await Promise.all(count.mock.results.map((result) => result.value));
    await Promise.all(evict.mock.results.map((result) => result.value));

    expect(evict).toHaveBeenCalledTimes(1);
    const kept = await eventStore.getByAggregate(layout);
    expect(kept.length).toBeGreaterThanOrEqual(9_000);
    expect(kept.length).toBeLessThan(9_050);
    expect(kept.filter((event) => event.meta.id.startsWith('evt_new_'))).toHaveLength(50);
  }, 30_000);
});

describe('an edit from before a wipe', () => {
  let disconnect: () => void;
  beforeEach(async () => {
    await eventStore.clear();
    disconnect = connectEventStoreToBus();
  });
  afterEach(() => {
    disconnect();
    _resetAppDataCleared();
    clearRetryQueue();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('is not written by a retry that was waiting', async () => {
    vi.spyOn(eventStore, 'append').mockRejectedValueOnce(new Error('connection lost'));
    const event = makeEvent('evt_waiting');
    eventBus.publish(event);
    await vi.waitFor(() => expect(getPendingRetryCount()).toBe(1));

    beginDataClear(false);
    vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ['Date'] });
    await _processRetries();

    expect(getPendingRetryCount()).toBe(0);
    expect(await eventStore.count(event.meta.aggregateId)).toBe(0);
  });

  it('is not made in a tab that still shows what was wiped', async () => {
    beginDataClear(false);
    await eventStore.append([makeEvent('evt_still_open')]);
    expect(await eventStore.count()).toBe(0);
  });

  it('is not written when the wipe comes while its database opens', async () => {
    eventDb.close();
    const written = eventStore.append([makeEvent('evt_opening')]);
    beginDataClear(false);
    await written;
    expect(await eventStore.count()).toBe(0);
  });
});
