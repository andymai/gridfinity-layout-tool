import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  redis: true,
  index: {} as Record<string, { modifiedAt: number; sizeBytes: number; deletedAt?: number }>,
  designIndex: {} as Record<string, { modifiedAt: number; sizeBytes: number; deletedAt?: number }>,
  folderIndex: {} as Record<string, { modifiedAt: number; sizeBytes: number; deletedAt?: number }>,
  blobs: {} as Record<string, unknown>,
  paths: [] as string[],
  atOnce: 0,
  most: 0,
}));

vi.mock('../rateLimit.js', () => ({ getRedis: () => (mocks.redis ? {} : null) }));
vi.mock('../userIndex.js', () => ({
  getIndex: (_redis: unknown, _userId: string, kind: string) =>
    Promise.resolve(
      kind === 'layouts'
        ? mocks.index
        : kind === 'designs'
          ? mocks.designIndex
          : kind === 'folders'
            ? mocks.folderIndex
            : {}
    ),
  getEntry: (_redis: unknown, _userId: string, kind: string, id: string) =>
    Promise.resolve((kind === 'designs' ? mocks.designIndex : mocks.index)[id] ?? null),
}));
vi.mock('../blobStore.js', () => ({
  getJson: async (path: string) => {
    mocks.paths.push(path);
    mocks.most = Math.max(mocks.most, ++mocks.atOnce);
    await Promise.resolve();
    mocks.atOnce--;
    return mocks.blobs[path] ?? null;
  },
}));

import { accountOf, syncSource } from './accountSource.js';

const id = (n: number): string => `layout${String(n).padStart(6, '0')}`;
const path = (userId: string, n: number): string => `users/${userId}/layouts/${id(n)}.json`;

beforeEach(() => {
  mocks.redis = true;
  mocks.index = {};
  mocks.designIndex = {};
  mocks.folderIndex = {};
  mocks.blobs = {};
  mocks.paths = [];
  mocks.atOnce = 0;
  mocks.most = 0;
});

describe('accountOf', () => {
  it('reads the account that the token check put in the auth info', () => {
    const auth = { token: 't', clientId: 'c', scopes: ['library:read'] };
    expect(accountOf({ ...auth, extra: { userId: 'u1', clientName: 'Desk Helper' } })).toEqual({
      userId: 'u1',
      scopes: ['library:read'],
      client: 'Desk Helper',
    });
    expect(accountOf({ ...auth, extra: { userId: 'u1' } })?.client).toBe('');
    expect(accountOf(auth)).toBeNull();
    expect(accountOf({ ...auth, extra: { userId: 7 } })).toBeNull();
    expect(accountOf(undefined)).toBeNull();
  });
});

describe('syncSource', () => {
  it('reads the newest layouts of one account, a few at a time', async () => {
    for (let n = 0; n < 12; n++) {
      mocks.index[id(n)] = { modifiedAt: n, sizeBytes: 1 };
      mocks.blobs[path('u1', n)] = { layout: { name: `L${n}` }, modifiedAt: n };
    }
    mocks.index[id(50)] = { modifiedAt: 99, sizeBytes: 1, deletedAt: 100 };
    mocks.index['../../other'] = { modifiedAt: 98, sizeBytes: 1 };
    const read = await syncSource.layouts('u1', 8);
    expect(read?.total).toBe(12);
    expect(read?.stored.map((one) => one.id)).toEqual([11, 10, 9, 8, 7, 6, 5, 4].map(id));
    expect(read?.stored[0]).toEqual({ id: id(11), modifiedAt: 11, layout: { name: 'L11' } });
    expect(mocks.paths.every((one) => one.startsWith('users/u1/layouts/'))).toBe(true);
    expect(mocks.most).toBeLessThanOrEqual(5);
  });

  it('leaves out a layout whose blob is gone', async () => {
    mocks.index[id(1)] = { modifiedAt: 1, sizeBytes: 1 };
    mocks.index[id(2)] = { modifiedAt: 2, sizeBytes: 1 };
    mocks.blobs[path('u1', 1)] = { layout: {} };
    const read = await syncSource.layouts('u1', 8);
    expect(read?.stored.map((one) => one.id)).toEqual([id(1)]);
    expect(read?.total).toBe(2);
  });

  it('reads one layout only when the index of the account has it', async () => {
    mocks.index[id(1)] = { modifiedAt: 5, sizeBytes: 1 };
    mocks.index[id(2)] = { modifiedAt: 6, sizeBytes: 1, deletedAt: 7 };
    mocks.blobs[path('u1', 1)] = { layout: { name: 'One' } };
    mocks.blobs[path('u1', 3)] = { layout: { name: 'Not in the index' } };
    expect(await syncSource.layout('u1', id(1))).toEqual({
      id: id(1),
      modifiedAt: 5,
      layout: { name: 'One' },
    });
    expect(await syncSource.layout('u1', id(2))).toBeNull();
    expect(await syncSource.layout('u1', id(3))).toBeNull();
    expect(await syncSource.layout('u1', '../../u2/layouts/x')).toBeNull();
    expect(mocks.paths).toEqual([path('u1', 1)]);
  });

  it('reads designs from the design index and the design files of the account', async () => {
    mocks.designIndex[id(1)] = { modifiedAt: 5, sizeBytes: 1 };
    mocks.designIndex[id(2)] = { modifiedAt: 6, sizeBytes: 1, deletedAt: 7 };
    mocks.index[id(3)] = { modifiedAt: 8, sizeBytes: 1 };
    mocks.blobs[`users/u1/designs/${id(1)}.json`] = { design: { name: 'D' }, modifiedAt: 5 };
    mocks.blobs[`users/u1/designs/${id(3)}.json`] = { design: { name: 'Not in the index' } };
    expect(await syncSource.designs('u1', 8)).toEqual({
      total: 1,
      stored: [{ id: id(1), modifiedAt: 5, design: { name: 'D' } }],
    });
    expect(await syncSource.design('u1', id(1))).toEqual({
      id: id(1),
      modifiedAt: 5,
      design: { name: 'D' },
    });
    expect(await syncSource.design('u1', id(2))).toBeNull();
    expect(await syncSource.design('u1', id(3))).toBeNull();
    expect(mocks.paths.every((one) => one.startsWith('users/u1/designs/'))).toBe(true);
  });

  it('takes the id that the app gives a new design, for designs only', async () => {
    const own = 'design_1730000000000_abc123';
    mocks.designIndex[own] = { modifiedAt: 5, sizeBytes: 1 };
    mocks.index[own] = { modifiedAt: 5, sizeBytes: 1 };
    mocks.blobs[`users/u1/designs/${own}.json`] = { design: { name: 'D' } };
    mocks.blobs[`users/u1/layouts/${own}.json`] = { layout: {} };
    expect((await syncSource.designs('u1', 8))?.stored.map((one) => one.id)).toEqual([own]);
    expect(await syncSource.design('u1', own)).toMatchObject({ id: own });
    expect(await syncSource.design('u1', 'design_../../x_abc123')).toBeNull();
    expect((await syncSource.layouts('u1', 8))?.total).toBe(0);
    expect(await syncSource.layout('u1', own)).toBeNull();
  });

  const putFolder = (id: string, parentId: string | null, deletedAt?: number): void => {
    mocks.folderIndex[id] = { modifiedAt: 3, sizeBytes: 1, ...(deletedAt ? { deletedAt } : {}) };
    mocks.blobs[`users/u1/folders/${id}.json`] = { folder: { name: id, parentId }, modifiedAt: 3 };
  };

  it('reads each live folder of the account', async () => {
    putFolder('folder_1_a', null);
    putFolder('folder_2_b', 'folder_1_a');
    putFolder('folder_3_c', null, 9);
    putFolder('../../other', null);
    mocks.folderIndex['folder_4_d'] = { modifiedAt: 3, sizeBytes: 1 };
    const read = await syncSource.folders('u1');
    expect(read?.total).toBe(3);
    expect(read?.stored).toEqual([
      { id: 'folder_1_a', modifiedAt: 3, folder: { name: 'folder_1_a', parentId: null } },
      { id: 'folder_2_b', modifiedAt: 3, folder: { name: 'folder_2_b', parentId: 'folder_1_a' } },
    ]);
    expect(mocks.paths.every((one) => one.startsWith('users/u1/folders/folder_'))).toBe(true);
    expect(mocks.most).toBeLessThanOrEqual(20);
  });

  it('reads only the named folders and the folders above them', async () => {
    putFolder('folder_1_a', null);
    putFolder('folder_2_b', 'folder_1_a');
    putFolder('folder_3_c', 'folder_2_b');
    putFolder('folder_4_d', null);
    putFolder('folder_5_e', 'folder_5_e');
    const read = await syncSource.folders('u1', [
      'folder_3_c',
      'folder_3_c',
      'folder_5_e',
      'folder_9_z',
      '../../u2/folders/x',
    ]);
    expect(read?.total).toBe(5);
    expect(read?.stored.map((one) => one.id).sort()).toEqual([
      'folder_1_a',
      'folder_2_b',
      'folder_3_c',
      'folder_5_e',
    ]);
    expect([...mocks.paths].sort()).toEqual(
      ['folder_1_a', 'folder_2_b', 'folder_3_c', 'folder_5_e'].map(
        (one) => `users/u1/folders/${one}.json`
      )
    );
  });

  it('reads a parent of two named folders one time', async () => {
    putFolder('folder_1_a', null);
    putFolder('folder_2_b', 'folder_1_a');
    putFolder('folder_3_c', 'folder_2_b');
    putFolder('folder_4_d', 'folder_2_b');
    await syncSource.folders('u1', ['folder_3_c', 'folder_4_d']);
    expect([...mocks.paths].sort()).toEqual(
      ['folder_1_a', 'folder_2_b', 'folder_3_c', 'folder_4_d'].map(
        (one) => `users/u1/folders/${one}.json`
      )
    );
  });

  it('says so when Redis is not there', async () => {
    mocks.redis = false;
    expect(await syncSource.folders('u1')).toBeNull();
    expect(await syncSource.layouts('u1', 8)).toBeNull();
    expect(await syncSource.layout('u1', id(1))).toBe('unavailable');
    expect(await syncSource.designs('u1', 8)).toBeNull();
    expect(await syncSource.design('u1', id(1))).toBe('unavailable');
  });
});
