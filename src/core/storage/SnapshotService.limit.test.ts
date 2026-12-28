import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import {
  createSnapshot,
  loadSnapshots,
  MAX_UNLABELED_SNAPSHOTS,
} from '@/core/storage/SnapshotService';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { LAYOUT_DB_NAME } from '@/core/storage/storageKeys';
import { installIndexedDbFaults, loseNextCommit } from '@/test/indexedDbFaults';

vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));

const DRAWER = 'drawer';

async function addVersions(count: number, label?: string): Promise<string[]> {
  const ids: string[] = [];
  for (let version = 0; version < count; version++) {
    ids.push((await createSnapshot(DRAWER, createDefaultLayout(), label)).id);
  }
  return ids;
}

async function keptIds(): Promise<string[]> {
  return (await loadSnapshots(DRAWER)).map(({ id }) => id).reverse();
}

function refuseCommitOfNextPut(): void {
  const put = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
    this: IDBObjectStore,
    ...args: Parameters<typeof put>
  ) {
    const request = put.apply(this, args);
    const transaction = this.transaction as unknown as { _abort(errorName: string): void };
    request.addEventListener('success', () => transaction._abort('QuotaExceededError'));
    return request;
  });
}

describe('the limit on versions with no label', () => {
  let uninstallFaults: () => void = () => undefined;

  beforeEach(async () => {
    await indexedDb.clearAllData();
    let now = 1000;
    vi.spyOn(Date, 'now').mockImplementation(() => now++);
    uninstallFaults = installIndexedDbFaults();
  });

  afterEach(() => {
    uninstallFaults();
    vi.restoreAllMocks();
  });

  it('removes the oldest version when a new one goes over the limit', async () => {
    const before = await addVersions(MAX_UNLABELED_SNAPSHOTS);
    const [added] = await addVersions(1);
    expect(await keptIds()).toEqual([...before.slice(1), added]);
  });

  it.each([undefined, 'Copy from the other tab'])(
    'removes no older version when storage refuses the new one (label: %s)',
    async (label) => {
      const before = await addVersions(MAX_UNLABELED_SNAPSHOTS);
      refuseCommitOfNextPut();

      await expect(createSnapshot(DRAWER, createDefaultLayout(), label)).rejects.toMatchObject({
        name: 'QuotaExceededError',
      });
      expect(await keptIds()).toEqual(before);
    }
  );

  it('removes no older version for a new one with a label', async () => {
    const before = await addVersions(MAX_UNLABELED_SNAPSHOTS);
    const [labeled] = await addVersions(1, 'Copy from the other tab');
    expect(await keptIds()).toEqual([...before, labeled]);
  });

  it('keeps an older version with a label and removes the oldest one without', async () => {
    const labeled = await addVersions(1, 'Important');
    const before = await addVersions(MAX_UNLABELED_SNAPSHOTS);
    const added = await addVersions(1);
    expect(await keptIds()).toEqual([...labeled, ...before.slice(1), ...added]);
  });

  it('does not count versions with a label', async () => {
    const labeled = await addVersions(MAX_UNLABELED_SNAPSHOTS + 3, 'Important');
    const added = await addVersions(1);
    expect(await keptIds()).toEqual([...labeled, ...added]);
  });

  it('removes one version when the write runs again after a lost commit', async () => {
    const before = await addVersions(MAX_UNLABELED_SNAPSHOTS);
    loseNextCommit(LAYOUT_DB_NAME, 'snapshots');
    const [added] = await addVersions(1);
    expect(await keptIds()).toEqual([...before.slice(1), added]);
  });

  it('removes the first of the versions made in one millisecond', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(5000);
    const before = await addVersions(MAX_UNLABELED_SNAPSHOTS);
    const [added] = await addVersions(1);
    expect((await keptIds()).sort()).toEqual([...before.slice(1), added].sort());
  });

  it('removes no version of another layout', async () => {
    const other = await createSnapshot('other', createDefaultLayout());
    await addVersions(MAX_UNLABELED_SNAPSHOTS + 1);
    expect(await loadSnapshots('other')).toEqual([other]);
  });
});
