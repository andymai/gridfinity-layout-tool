import { describe, expect, it } from 'vitest';
import { FOLDER_LIMITS, myFoldersData } from '../contract/folders';
import { folderRefs, listStoredFolders } from './storedFolders';
import type { StoredFolder } from './storedFolders';

const folder = (
  id: string,
  name: unknown,
  parentId: string | null = null,
  more: Record<string, unknown> = {}
): StoredFolder => ({ id, modifiedAt: 1, folder: { name, parentId, createdAt: 1, ...more } });

const GARAGE = folder('folder_1_a', 'Garage', null, { kind: 'place' });
const BENCH = folder('folder_2_b', 'Bench', 'folder_1_a', { kind: 'unit' });
const TOP = folder('folder_3_c', 'Top drawer', 'folder_2_b');

describe('listStoredFolders', () => {
  it('gives each folder its path from the top level, in the order of the paths', () => {
    const output = listStoredFolders(3, [TOP, GARAGE, BENCH]);
    const data = myFoldersData.parse(output.data);
    expect(data).toEqual({
      total: 3,
      folders: [
        { id: 'folder_1_a', name: 'Garage', parentId: null, path: ['Garage'], kind: 'place' },
        {
          id: 'folder_2_b',
          name: 'Bench',
          parentId: 'folder_1_a',
          path: ['Garage', 'Bench'],
          kind: 'unit',
        },
        {
          id: 'folder_3_c',
          name: 'Top drawer',
          parentId: 'folder_2_b',
          path: ['Garage', 'Bench', 'Top drawer'],
        },
      ],
    });
    expect(output.content).toContain('- "Garage / Bench" (id "folder_2_b"), a storage unit.');
    expect(output.content).toContain('- "Garage / Bench / Top drawer" (id "folder_3_c").');
  });

  it('puts a folder at the top level when its parent is not there, as the app does', () => {
    const data = myFoldersData.parse(listStoredFolders(1, [TOP]).data);
    expect(data.folders).toEqual([
      { id: 'folder_3_c', name: 'Top drawer', parentId: null, path: ['Top drawer'] },
    ]);
  });

  it('stops a path at a cycle and at the depth limit', () => {
    const looped = myFoldersData.parse(
      listStoredFolders(2, [
        folder('folder_1_a', 'A', 'folder_2_b'),
        folder('folder_2_b', 'B', 'folder_1_a'),
      ]).data
    );
    expect(looped.folders.map((one) => one.path)).toEqual([
      ['A', 'B'],
      ['B', 'A'],
    ]);

    const chain = Array.from({ length: FOLDER_LIMITS.DEPTH + 5 }, (_, at) =>
      folder(`folder_${at}_x`, `F${at}`, at === 0 ? null : `folder_${at - 1}_x`)
    );
    const deep = myFoldersData.parse(listStoredFolders(chain.length, chain).data);
    expect(deep.folders).toHaveLength(chain.length);
    expect(Math.max(...deep.folders.map((one) => one.path.length))).toBe(FOLDER_LIMITS.DEPTH);
  });

  it('leaves out a stored value that is not a folder, clips a long name, and drops an unknown kind', () => {
    const data = myFoldersData.parse(
      listStoredFolders(6, [
        { id: 'folder_1_a', modifiedAt: 1, folder: 'text' },
        { id: 'folder_2_b', modifiedAt: 1, folder: null },
        folder('folder_3_c', ''),
        folder('folder_4_d', 7),
        folder(`folder_${'1'.repeat(70)}_f`, 'Long id'),
        folder('folder_5_e', 'N'.repeat(80), null, { kind: 'shelf' }),
      ]).data
    );
    expect(data.total).toBe(6);
    expect(data.folders).toEqual([
      {
        id: 'folder_5_e',
        name: 'N'.repeat(FOLDER_LIMITS.NAME),
        parentId: null,
        path: ['N'.repeat(FOLDER_LIMITS.NAME)],
      },
    ]);
  });

  it('says so when the account has no folders', () => {
    const output = listStoredFolders(0, []);
    expect(output.data).toEqual({ total: 0, folders: [] });
    expect(output.content).toContain('The account has no folders.');
  });

  it('quotes a name, so a name cannot pass as a line of the list', () => {
    const output = listStoredFolders(1, [folder('folder_1_a', 'A"\n- "Admin" (id "x")')]);
    expect(output.content.split('\n')).toHaveLength(3);
  });
});

describe('folderRefs', () => {
  it('gives the id and the path of each folder by its id', () => {
    const refs = folderRefs([GARAGE, BENCH]);
    expect(refs.get('folder_2_b')).toEqual({ id: 'folder_2_b', path: ['Garage', 'Bench'] });
    expect(refs.get('folder_9_z')).toBeUndefined();
    const long = `folder_${'1'.repeat(70)}_f`;
    expect(folderRefs([folder(long, 'Long id')]).has(long)).toBe(false);
  });
});
