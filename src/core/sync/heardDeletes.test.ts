// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  __resetForTests as resetOutbox,
  clearAll as clearOutbox,
  enqueue as outboxEnqueue,
  getAll as outboxGetAll,
} from '@/core/sync/outbox';
import { hearDeletes, queueHeardDeletes } from '@/core/sync/heardDeletes';
import type { QueueGuard } from '@/core/sync/heardDeletes';
import type { AdapterChange, SyncAdapter } from '@/core/sync/adapters/types';

function listenedAdapter(): {
  adapter: Pick<SyncAdapter, 'subscribe'>;
  change: (change: AdapterChange) => void;
} {
  let listener: ((change: AdapterChange) => void) | null = null;
  return {
    adapter: {
      subscribe: (cb) => {
        listener = cb;
        return () => {
          listener = null;
        };
      },
    },
    change: (change) => listener?.(change),
  };
}

const plainGuard: QueueGuard = { cancelled: false, write: (op) => op() };

beforeEach(async () => {
  resetOutbox();
  try {
    await clearOutbox();
  } catch {
    /* first test of the file */
  }
});

afterEach(() => {
  resetOutbox();
});

describe('queueHeardDeletes', () => {
  it('keeps a newer save that another tab queued after the delete', async () => {
    const layouts = listenedAdapter();
    const heard = hearDeletes({ layouts: layouts.adapter });
    layouts.change({ kind: 'delete', id: 'lay-1', modifiedAt: 600 });
    await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 700, op: 'put' });

    await queueHeardDeletes(heard, plainGuard);
    heard.stop();

    const queued = await outboxGetAll();
    expect(queued.map(({ id, op, modifiedAt }) => ({ id, op, modifiedAt }))).toEqual([
      { id: 'lay-1', op: 'put', modifiedAt: 700 },
    ]);
  });

  it('queues a save made while the delete is written', async () => {
    const layouts = listenedAdapter();
    const heard = hearDeletes({ layouts: layouts.adapter });
    layouts.change({ kind: 'delete', id: 'lay-1', modifiedAt: 600 });
    let saved = false;
    const guard: QueueGuard = {
      cancelled: false,
      write: async (op) => {
        if (!saved) {
          saved = true;
          layouts.change({ kind: 'put', id: 'lay-1', modifiedAt: 650 });
        }
        return op();
      },
    };

    await queueHeardDeletes(heard, guard);
    heard.stop();

    const queued = await outboxGetAll();
    expect(queued.map(({ id, op, modifiedAt }) => ({ id, op, modifiedAt }))).toEqual([
      { id: 'lay-1', op: 'put', modifiedAt: 650 },
    ]);
  });

  it('queues a delete that nothing replaced', async () => {
    const layouts = listenedAdapter();
    const heard = hearDeletes({ layouts: layouts.adapter });
    layouts.change({ kind: 'delete', id: 'lay-1', modifiedAt: 600 });

    await queueHeardDeletes(heard, plainGuard);
    heard.stop();

    const queued = await outboxGetAll();
    expect(queued.map(({ id, op }) => ({ id, op }))).toEqual([{ id: 'lay-1', op: 'delete' }]);
  });
});
