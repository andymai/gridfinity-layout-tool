// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { clearAll, enqueueMany, getAll } from './outbox';
import { dropOutdatedDeletes, holdDeletes } from './outdatedDeletes';

const POLL_INTERVAL_MS = 45_000;
const write = (op: () => Promise<void>): Promise<void> => op();

beforeEach(async () => {
  await clearAll();
  await enqueueMany([
    { kind: 'layouts', id: 'save', modifiedAt: 1, op: 'put' },
    { kind: 'layouts', id: 'before', modifiedAt: 1, op: 'delete' },
    { kind: 'layouts', id: 'during', modifiedAt: 5, op: 'delete' },
  ]);
});

it('holds only a delete from before the merge, until a pull had its turn', async () => {
  await holdDeletes(5, write);
  const nextPull = Date.now() + POLL_INTERVAL_MS;
  const held = (await getAll()).filter((entry) => entry.nextAttemptAt > nextPull);
  expect(held.map(({ id }) => id)).toEqual(['before']);
});

it('drops only a delete that is older than the copy', async () => {
  const copy = { modifiedAt: 5 };
  await dropOutdatedDeletes({ layouts: { save: copy, before: copy, during: copy } }, write);
  expect((await getAll()).map(({ id }) => id).sort()).toEqual(['during', 'save']);
});
