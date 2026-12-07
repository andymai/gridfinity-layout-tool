import { FOLDER_LIMITS, formatMyFolders, myFoldersData } from '../contract/folders';
import type { FolderRef, MyFoldersData } from '../contract/folders';
import type { ToolOutput } from '../contract/tool';
import { record } from './storedLayouts';

export interface StoredFolder {
  readonly id: string;
  readonly modifiedAt: number;
  readonly folder: unknown;
}

type Listed = MyFoldersData['folders'][number];
type Kind = NonNullable<Listed['kind']>;

const isKind = (value: unknown): value is Kind =>
  value === 'place' || value === 'area' || value === 'unit';

interface Read {
  readonly id: string;
  readonly name: string;
  readonly parentId: string | null;
  readonly kind?: Kind;
}

function read(stored: StoredFolder): Read | null {
  const folder = record(stored.folder);
  // The sync store sets no limit on the digits of a folder id.
  if (stored.id.length > FOLDER_LIMITS.ID) return null;
  if (typeof folder?.name !== 'string' || folder.name === '') return null;
  return {
    id: stored.id,
    name: folder.name.slice(0, FOLDER_LIMITS.NAME),
    parentId: typeof folder.parentId === 'string' ? folder.parentId : null,
    ...(isKind(folder.kind) ? { kind: folder.kind } : {}),
  };
}

function tree(stored: readonly StoredFolder[]): Map<string, Read & { path: string[] }> {
  const known = new Map(stored.flatMap((one) => read(one) ?? []).map((one) => [one.id, one]));
  const pathOf = (folder: Read): string[] => {
    const path: string[] = [];
    const seen = new Set<string>();
    let current: Read | undefined = folder;
    while (current !== undefined && !seen.has(current.id) && path.length < FOLDER_LIMITS.DEPTH) {
      seen.add(current.id);
      path.unshift(current.name);
      current = current.parentId === null ? undefined : known.get(current.parentId);
    }
    return path;
  };
  return new Map(
    [...known.values()].map((folder) => [
      folder.id,
      {
        ...folder,
        // The app shows a folder at the top level when its parent is not there.
        parentId: folder.parentId !== null && known.has(folder.parentId) ? folder.parentId : null,
        path: pathOf(folder),
      },
    ])
  );
}

/** The path of each folder in `stored`, by its id, for a list that names the folder of an item. */
export function folderRefs(stored: readonly StoredFolder[]): Map<string, FolderRef> {
  return new Map([...tree(stored)].map(([id, folder]) => [id, { id, path: folder.path }]));
}

/** The list for `list_my_folders`, in the order of the paths. A path stops at a cycle. */
export function listStoredFolders(
  total: number,
  stored: readonly StoredFolder[]
): ToolOutput<MyFoldersData> {
  const folders = [...tree(stored).values()]
    .flatMap((folder): Listed[] => {
      const entry = myFoldersData.shape.folders.element.safeParse(folder);
      return entry.success ? [entry.data] : [];
    })
    .sort((a, b) => a.path.join('\n').localeCompare(b.path.join('\n')))
    .slice(0, FOLDER_LIMITS.LISTED);
  const data = { total: Math.min(Math.max(total, folders.length), 100_000), folders };
  return { isError: false, content: formatMyFolders(data), data };
}
