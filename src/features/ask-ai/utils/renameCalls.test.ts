import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RENAME_ITEM, renameItemData } from '@/agent/contract';
import { OK, err, storageUnavailable } from '@/core/result';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import type { DesignStorePort } from '@/core/storage/designStorePort';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { gridUnits, heightUnits, layoutId } from '@/core/types';
import type { LayoutEntry } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { changeOwnerOf, registerDesignRenamer } from '../adapter';
import type { DesignRenamer } from '../adapter';
import { applyRenameCall, isRenameCall, prepareRenameCall } from './renameCalls';
import type { RenameCallData } from './renameCalls';

const t = (key: string, vars?: Readonly<Record<string, string | number>>): string =>
  vars === undefined ? key : `${key} ${JSON.stringify(vars)}`;

function entry(id: string, name: string): LayoutEntry {
  return {
    id: layoutId(id),
    name,
    createdAt: 1,
    modifiedAt: 2,
    preview: {
      drawerWidth: gridUnits(4),
      drawerDepth: gridUnits(4),
      drawerHeight: heightUnits(6),
      binCount: 0,
      layerCount: 1,
      binMap: [],
    },
  };
}

const designNames = new Map<string, string>();
const listeners = new Set<() => void>();
const renamer: DesignRenamer = {
  rename: (id, name) => {
    designNames.set(id, name);
    for (const listener of listeners) listener();
    return Promise.resolve(OK);
  },
  nameOf: (id) => designNames.get(id) ?? null,
  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

const port = {
  listDesignSummaries: () =>
    Promise.resolve({
      ok: true,
      value: [...designNames].map(([id, name]) => ({ id, name })),
    }),
} as unknown as DesignStorePort;

const entryName = (id: string): string | undefined =>
  useLibraryStore.getState().library.entries.find((one) => one.id === id)?.name;

let seq = 0;
const call = (input: unknown) =>
  prepareRenameCall({ id: `toolu_${++seq}`, name: RENAME_ITEM, input }, t);

describe('rename calls', () => {
  const setName = vi.fn();
  const owner = () => {
    const found = changeOwnerOf('rename');
    if (!found) throw new Error('no rename owner');
    return found;
  };

  beforeEach(() => {
    resetAllStores();
    setName.mockReset();
    designNames.clear();
    designNames.set('vice', 'Vice Grips');
    registerDesignStorePort(port);
    registerDesignRenamer(() => Promise.resolve(renamer));
    const library = useLibraryStore.getState().library;
    useLibraryStore.setState({
      library: {
        ...library,
        activeLayoutId: layoutId('desk'),
        entries: [entry('desk', 'Workbench drawer'), entry('garage', 'Garage')],
      },
    });
    useLayoutStore.setState({ activeLayoutId: layoutId('desk') });
  });

  afterEach(() => {
    resetDesignStorePort();
    registerDesignRenamer(null);
  });

  it('shows the kind, the old name and the new name on the card', async () => {
    const card = await call({ kind: 'design', id: 'vice', name: 'Vice Grips 5' });
    expect(isRenameCall(card)).toBe(true);
    expect(card.settled).toBeUndefined();
    expect(card.unavailable).toBe(false);
    expect((card.data as RenameCallData).rename).toEqual({
      kind: 'design',
      id: 'vice',
      from: 'Vice Grips',
      to: 'Vice Grips 5',
    });
  });

  it('sends a refusal back at once, with no card', async () => {
    const card = await call({ kind: 'layout', id: 'gone', name: 'X' });
    expect(card.settled).toMatchObject({ outcome: 'refused' });
  });

  it('renames a layout through the library and the open editor, and its Undo restores it', async () => {
    const card = await call({ kind: 'layout', id: 'desk', name: 'Garage drawer' });
    const applied = await applyRenameCall(card, { setName });
    expect(applied).toEqual({
      outcome: 'applied',
      kind: 'layout',
      from: 'Workbench drawer',
      to: 'Garage drawer',
    });
    expect(entryName('desk')).toBe('Garage drawer');
    expect(setName).toHaveBeenCalledWith('Garage drawer');
    expect(owner().canUndo(card.id)).toBe(true);
    owner().undo(card.id);
    await vi.waitFor(() => expect(entryName('desk')).toBe('Workbench drawer'));
    expect(setName).toHaveBeenLastCalledWith('Workbench drawer');
    expect(owner().canUndo(card.id)).toBe(false);
  });

  it('hides the Undo once the item has another name', async () => {
    const card = await call({ kind: 'layout', id: 'garage', name: 'Shed' });
    await applyRenameCall(card, { setName });
    expect(setName).not.toHaveBeenCalled();
    expect(owner().canUndo(card.id)).toBe(true);
    const library = useLibraryStore.getState().library;
    useLibraryStore.setState({
      library: {
        ...library,
        entries: library.entries.map((one) =>
          one.id === 'garage' ? { ...one, name: 'Barn' } : one
        ),
      },
    });
    expect(owner().canUndo(card.id)).toBe(false);
  });

  it('prepares again at Apply and refuses a rename that the item already has', async () => {
    const card = await call({ kind: 'design', id: 'vice', name: 'Vice Grips 5' });
    designNames.set('vice', 'Vice Grips 5');
    const applied = await applyRenameCall(card, { setName });
    expect(applied).toMatchObject({ outcome: 'refused' });
    expect(owner().canUndo(card.id)).toBe(false);
  });

  it('renames a design through the app, and its Undo restores the old name', async () => {
    const card = await call({ kind: 'design', id: 'vice', name: 'Vice Grips 5' });
    const applied = await applyRenameCall(card, { setName });
    expect(applied).toMatchObject({ outcome: 'applied', from: 'Vice Grips', to: 'Vice Grips 5' });
    expect(designNames.get('vice')).toBe('Vice Grips 5');
    expect(owner().canUndo(card.id)).toBe(true);
    owner().undo(card.id);
    await vi.waitFor(() => expect(designNames.get('vice')).toBe('Vice Grips'));
    expect(owner().canUndo(card.id)).toBe(false);
  });

  it('renames a design whose old name is longer than the limit on new names', async () => {
    const long = `Copy of ${'x'.repeat(100)}`;
    designNames.set('copy', long);
    const card = await call({ kind: 'design', id: 'copy', name: 'Vice Grips 5' });
    const applied = await applyRenameCall(card, { setName });
    expect(applied).toEqual({ outcome: 'applied', kind: 'design', from: long, to: 'Vice Grips 5' });
    expect(renameItemData.safeParse(applied).success).toBe(true);
  });

  it('keeps the Undo and shows an error when the old name fails to save, so Undo can retry', async () => {
    const card = await call({ kind: 'design', id: 'vice', name: 'Vice Grips 5' });
    await applyRenameCall(card, { setName });
    const rename = vi
      .spyOn(renamer, 'rename')
      .mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
    owner().undo(card.id);
    await vi.waitFor(() =>
      expect(useToastStore.getState().toasts).toEqual([expect.objectContaining({ type: 'error' })])
    );
    expect(designNames.get('vice')).toBe('Vice Grips 5');
    expect(owner().canUndo(card.id)).toBe(true);
    owner().undo(card.id);
    await vi.waitFor(() => expect(designNames.get('vice')).toBe('Vice Grips'));
    expect(owner().canUndo(card.id)).toBe(false);
    rename.mockRestore();
  });

  it('leaves the card unavailable when the device cannot list its designs', async () => {
    resetDesignStorePort();
    const card = await call({ kind: 'design', id: 'vice', name: 'Vice Grips 5' });
    expect(card.unavailable).toBe(true);
    expect(card.settled).toBeUndefined();
  });
});
