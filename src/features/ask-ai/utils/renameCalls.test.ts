import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RENAME_ITEM, renameItemData } from '@/agent/contract';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { err, ok, storageUnavailable } from '@/core/result';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import type { DesignStorePort } from '@/core/storage/designStorePort';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { gridUnits, heightUnits, layoutId } from '@/core/types';
import type { LayoutEntry } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { changeOwnerOf, registerDesignRenamer } from '../adapter';
import type { DesignRenamer } from '../adapter';
import { applyRenameCall, isRenameCall, prepareRenameCall, renameDecision } from './renameCalls';
import type { RenameCallData } from './renameCalls';

const captured = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: captured }));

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
const unlisted = new Set<string>();
const listeners = new Set<() => void>();
const renamer: DesignRenamer = {
  rename: (id, name, from) => {
    if (designNames.get(id) !== from) return Promise.resolve(ok(false));
    designNames.set(id, name);
    for (const listener of listeners) listener();
    return Promise.resolve(ok(true));
  },
  nameOf: (id) => (unlisted.has(id) ? null : (designNames.get(id) ?? null)),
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
  // The editor's own setName writes the open layout's name, which the guard reads.
  const writes = {
    setName: (name: string) => {
      useLayoutStore.setState((state) => ({ layout: { ...state.layout, name } }));
      setName(name);
    },
  };
  const owner = () => {
    const found = changeOwnerOf('rename');
    if (!found) throw new Error('no rename owner');
    return found;
  };

  beforeEach(async () => {
    resetAllStores();
    // A rename keeps later saves in storage, so the names of an earlier test must go.
    await clearAllData();
    setName.mockReset();
    captured.mockReset();
    designNames.clear();
    unlisted.clear();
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
    useLayoutStore.setState((state) => ({
      activeLayoutId: layoutId('desk'),
      layout: { ...state.layout, name: 'Workbench drawer' },
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetDesignStorePort();
    registerDesignRenamer(null);
  });

  it('shows the kind, the old name and the new name on the card', async () => {
    const card = await call({ kind: 'design', id: 'vice', name: 'Vice Grips 5' });
    expect(isRenameCall(card)).toBe(true);
    expect(card.settled).toBeUndefined();
    expect(card.unavailable).toBe(false);
    expect((card.data as RenameCallData).renames).toEqual([
      { kind: 'design', id: 'vice', from: 'Vice Grips', to: 'Vice Grips 5' },
    ]);
    expect(card.title).toBe('askAi.rename.title {"name":"Vice Grips 5"}');
  });

  it('sends a refusal back at once, with no card', async () => {
    const card = await call({ kind: 'layout', id: 'gone', name: 'X' });
    expect(card.settled).toMatchObject({ outcome: 'refused' });
  });

  it('renames a layout through the library and the open editor, and its Undo restores it', async () => {
    const card = await call({ kind: 'layout', id: 'desk', name: 'Garage drawer' });
    const applied = await applyRenameCall(card, writes);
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

  describe('a rename of the open layout, which is a step of its history', () => {
    const mutations = createCqrsMutations(commandBus);
    const { undo, redo } = useHistoryStore.getState();
    const undone = (id: string) => owner().undone?.(id);

    beforeEach(() => useHistoryStore.getState().clear());

    it('follows Undo and Redo of the layout, before and after its own Undo', async () => {
      const card = await call({ kind: 'layout', id: 'desk', name: 'Garage drawer' });
      await applyRenameCall(card, mutations);
      expect(undone(card.id)).toBe(false);
      undo();
      expect(undone(card.id)).toBe(true);
      redo();
      expect(undone(card.id)).toBe(false);

      expect(await owner().undo(card.id)).toBe(true);
      expect(undone(card.id)).toBe(true);
      undo();
      expect(useLayoutStore.getState().layout.name).toBe('Garage drawer');
      expect(undone(card.id)).toBe(false);
      expect(owner().canUndo(card.id)).toBe(true);
    });

    it('does not call a rename of several items undone when only the layout went back', async () => {
      const more = [{ kind: 'layout', id: 'garage', name: 'Shed' }];
      const card = await call({ kind: 'layout', id: 'desk', name: 'Garage drawer', more });
      await applyRenameCall(card, mutations);
      undo();
      expect(useLayoutStore.getState().layout.name).toBe('Workbench drawer');
      expect(undone(card.id)).toBeNull();
    });
  });

  it("shows the open layout's live name, which a header edit sets before autosave", async () => {
    useLayoutStore.setState((state) => ({ layout: { ...state.layout, name: 'Desk by hand' } }));
    const card = await call({ kind: 'layout', id: 'desk', name: 'Garage drawer' });
    expect((card.data as RenameCallData).renames).toEqual([
      { kind: 'layout', id: 'desk', from: 'Desk by hand', to: 'Garage drawer' },
    ]);
    expect(await applyRenameCall(card, writes)).toMatchObject({
      outcome: 'applied',
      from: 'Desk by hand',
    });
    expect(useLayoutStore.getState().layout.name).toBe('Garage drawer');
  });

  it('keeps a header edit of the open layout that comes while the card is open', async () => {
    const card = await call({ kind: 'layout', id: 'desk', name: 'Garage drawer' });
    useLayoutStore.setState((state) => ({ layout: { ...state.layout, name: 'Desk by hand' } }));
    const applied = await applyRenameCall(card, writes);
    expect(applied).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('another name'),
    });
    expect(useLayoutStore.getState().layout.name).toBe('Desk by hand');
    expect(entryName('desk')).toBe('Workbench drawer');
    expect(setName).not.toHaveBeenCalled();
  });

  it('hides the Undo of the open layout at a header edit before autosave, and tells the card', async () => {
    const card = await call({ kind: 'layout', id: 'desk', name: 'Garage drawer' });
    await applyRenameCall(card, writes);
    const seen: boolean[] = [];
    const stop = owner().subscribe(() => seen.push(owner().canUndo(card.id)));
    useLayoutStore.setState((state) => ({ layout: { ...state.layout, name: 'Desk by hand' } }));
    stop();
    expect(seen.at(-1)).toBe(false);
    owner().undo(card.id);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useLayoutStore.getState().layout.name).toBe('Desk by hand');
    expect(entryName('desk')).toBe('Garage drawer');
  });

  it('words a partial Apply with its count and the old names that stayed', () => {
    const first = {
      outcome: 'applied',
      kind: 'layout',
      from: 'Desk',
      to: 'Garage drawer',
    } as const;
    const unsaved = [
      { kind: 'design', from: 'Vice Grips', to: 'Vice Grips 5' },
      { kind: 'layout', from: 'Garage', to: 'Shed' },
    ] as const;
    expect(renameDecision('Rename 3 items', { ...first, unsaved: [...unsaved] }, t)).toEqual({
      summary: 'askAi.rename.partial {"count":3,"done":1}',
      unsaved: ['Vice Grips', 'Garage'],
    });
    expect(renameDecision('Rename to “Garage drawer”', first, t)).toEqual({
      summary: 'Rename to “Garage drawer”',
    });
  });

  it('hides the Undo once the item has another name', async () => {
    const card = await call({ kind: 'layout', id: 'garage', name: 'Shed' });
    await applyRenameCall(card, writes);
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
    const applied = await applyRenameCall(card, writes);
    expect(applied).toMatchObject({ outcome: 'refused' });
    expect(owner().canUndo(card.id)).toBe(false);
  });

  it('renames a design through the app, and its Undo restores the old name', async () => {
    const card = await call({ kind: 'design', id: 'vice', name: 'Vice Grips 5' });
    const applied = await applyRenameCall(card, writes);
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
    const applied = await applyRenameCall(card, writes);
    expect(applied).toEqual({
      outcome: 'applied',
      kind: 'design',
      from: `${long.slice(0, 99)}…`,
      to: 'Vice Grips 5',
    });
    expect(renameItemData.safeParse(applied).success).toBe(true);
    owner().undo(card.id);
    await vi.waitFor(() => expect(designNames.get('copy')).toBe(long));
  });

  it('bounds twenty long old names in one result, and Undo restores each in full', async () => {
    const ids = Array.from({ length: 20 }, (_, index) => `long${index}`);
    for (const id of ids) designNames.set(id, `${id} ${'\u{1F527}'.repeat(900)}`);
    const [first, ...more] = ids.map((id) => ({ kind: 'design', id, name: `${id} new` }));
    const card = await call({ ...first, more });
    const applied = await applyRenameCall(card, writes);
    expect(new TextEncoder().encode(JSON.stringify(applied)).length).toBeLessThan(16 * 1024);
    expect(renameItemData.safeParse(applied).success).toBe(true);
    expect(JSON.stringify(applied)).not.toMatch(/\\ud8/i);
    owner().undo(card.id);
    await vi.waitFor(() =>
      expect(designNames.get('long0')).toBe(`long0 ${'\u{1F527}'.repeat(900)}`)
    );
    expect(designNames.get('long19')).toBe(`long19 ${'\u{1F527}'.repeat(900)}`);
  });

  it('keeps the Undo and shows an error when the old name fails to save, so Undo can retry', async () => {
    const card = await call({ kind: 'design', id: 'vice', name: 'Vice Grips 5' });
    await applyRenameCall(card, writes);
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

  describe('reports of a rename that fails', () => {
    const error = new Error('broken');
    const prepareReport = { source: 'ask_ai_prepare_change', tool: 'rename' };
    const applyReport = { source: 'ask_ai_apply_change', tool: 'rename' };
    const input = { kind: 'design', id: 'vice', name: 'Vice Grips 5' };

    it('reports a read that throws for the card', async () => {
      vi.spyOn(port, 'listDesignSummaries').mockRejectedValue(error);
      expect(await call(input)).toMatchObject({ unavailable: true });
      expect(captured).toHaveBeenCalledExactlyOnceWith(error, prepareReport);
    });

    it('reports the cause of an error that the read gives, at the card and at Apply', async () => {
      const card = await call(input);
      vi.spyOn(port, 'listDesignSummaries').mockResolvedValue(
        err(storageUnavailable('indexedDB', error))
      );
      expect(await call(input)).toMatchObject({ unavailable: true });
      expect(captured).toHaveBeenCalledExactlyOnceWith(error, prepareReport);
      captured.mockClear();
      expect(await applyRenameCall(card, writes)).toMatchObject({ outcome: 'refused' });
      expect(captured).toHaveBeenCalledExactlyOnceWith(error, applyReport);
    });

    const writeFailures = [
      ['throws', () => Promise.reject(error)],
      ['gives an error', () => Promise.resolve(err(storageUnavailable('indexedDB', error)))],
    ] as const;

    it.each(writeFailures)('reports a write that %s at Apply', async (_name, fails) => {
      const card = await call(input);
      vi.spyOn(renamer, 'rename').mockImplementationOnce(fails);
      expect(await applyRenameCall(card, writes)).toMatchObject({
        outcome: 'refused',
        reason: expect.stringContaining('could not save'),
      });
      expect(captured).toHaveBeenCalledExactlyOnceWith(error, applyReport);
    });

    it.each(writeFailures)('reports an Undo that %s, and keeps it', async (_name, fails) => {
      const card = await call(input);
      await applyRenameCall(card, writes);
      expect(captured).not.toHaveBeenCalled();
      vi.spyOn(renamer, 'rename').mockImplementationOnce(fails);
      expect(await owner().undo(card.id)).toBe(false);
      expect(owner().canUndo(card.id)).toBe(true);
      expect(captured).toHaveBeenCalledExactlyOnceWith(error, applyReport);
    });
  });

  describe('several renames on one card', () => {
    const several = {
      kind: 'layout',
      id: 'desk',
      name: 'Garage drawer',
      more: [
        { kind: 'design', id: 'vice', name: 'Vice Grips 5' },
        { kind: 'layout', id: 'garage', name: 'Shed' },
      ],
    };

    it('reads the designs for a design past the first item, and counts the renames in the title', async () => {
      const card = await call(several);
      expect(card.title).toBe('askAi.rename.titleSeveral {"count":3}');
      expect((card.data as RenameCallData).renames).toEqual([
        { kind: 'layout', id: 'desk', from: 'Workbench drawer', to: 'Garage drawer' },
        { kind: 'design', id: 'vice', from: 'Vice Grips', to: 'Vice Grips 5' },
        { kind: 'layout', id: 'garage', from: 'Garage', to: 'Shed' },
      ]);
    });

    it('renames each item in order, and one Undo restores each old name', async () => {
      const card = await call(several);
      const applied = await applyRenameCall(card, writes);
      expect(applied).toEqual({
        outcome: 'applied',
        kind: 'layout',
        from: 'Workbench drawer',
        to: 'Garage drawer',
        more: [
          { kind: 'design', from: 'Vice Grips', to: 'Vice Grips 5' },
          { kind: 'layout', from: 'Garage', to: 'Shed' },
        ],
      });
      expect(renameItemData.safeParse(applied).success).toBe(true);
      expect([entryName('desk'), designNames.get('vice'), entryName('garage')]).toEqual([
        'Garage drawer',
        'Vice Grips 5',
        'Shed',
      ]);
      expect(owner().canUndo(card.id)).toBe(true);
      owner().undo(card.id);
      await vi.waitFor(() =>
        expect([entryName('desk'), designNames.get('vice'), entryName('garage')]).toEqual([
          'Workbench drawer',
          'Vice Grips',
          'Garage',
        ])
      );
      expect(owner().canUndo(card.id)).toBe(false);
    });

    it('stops at a name that does not save, names the rest, and Undo restores only the saved ones', async () => {
      const card = await call(several);
      const rename = vi
        .spyOn(renamer, 'rename')
        .mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
      const applied = await applyRenameCall(card, writes);
      rename.mockRestore();
      expect(applied).toEqual({
        outcome: 'applied',
        kind: 'layout',
        from: 'Workbench drawer',
        to: 'Garage drawer',
        unsaved: [
          { kind: 'design', from: 'Vice Grips', to: 'Vice Grips 5' },
          { kind: 'layout', from: 'Garage', to: 'Shed' },
        ],
      });
      expect(renameItemData.safeParse(applied).success).toBe(true);
      expect([designNames.get('vice'), entryName('garage')]).toEqual(['Vice Grips', 'Garage']);
      owner().undo(card.id);
      await vi.waitFor(() => expect(entryName('desk')).toBe('Workbench drawer'));
      expect(owner().canUndo(card.id)).toBe(false);
    });

    it('stops at a design whose saved name changed, also when the registry does not list it', async () => {
      unlisted.add('vice');
      const card = await call(several);
      setName.mockImplementationOnce(() => designNames.set('vice', 'Renamed by hand'));
      const applied = await applyRenameCall(card, writes);
      expect(applied).toMatchObject({
        outcome: 'applied',
        to: 'Garage drawer',
        unsaved: [
          { kind: 'design', from: 'Vice Grips', to: 'Vice Grips 5' },
          { kind: 'layout', from: 'Garage', to: 'Shed' },
        ],
      });
      expect([designNames.get('vice'), entryName('garage')]).toEqual(['Renamed by hand', 'Garage']);
    });

    it('starts no write after Stop, and names the rest as unsaved', async () => {
      const card = await call(several);
      const stop = new AbortController();
      setName.mockImplementationOnce(() => stop.abort());
      const applied = await applyRenameCall(card, writes, stop.signal);
      expect(applied).toMatchObject({
        outcome: 'applied',
        to: 'Garage drawer',
        unsaved: [
          { kind: 'design', from: 'Vice Grips', to: 'Vice Grips 5' },
          { kind: 'layout', from: 'Garage', to: 'Shed' },
        ],
      });
      expect([designNames.get('vice'), entryName('garage')]).toEqual(['Vice Grips', 'Garage']);
    });

    it('renames nothing after a Stop before Apply, and says so', async () => {
      const card = await call(several);
      const stop = new AbortController();
      stop.abort();
      const applied = await applyRenameCall(card, writes, stop.signal);
      expect(applied).toEqual({
        outcome: 'refused',
        reason: 'The reader stopped Apply before the app renamed an item.',
      });
      expect(entryName('desk')).toBe('Workbench drawer');
    });

    it('refuses when the first name does not save, and offers no Undo', async () => {
      const card = await call({ ...several, kind: 'design', id: 'vice', more: undefined });
      const rename = vi
        .spyOn(renamer, 'rename')
        .mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
      const applied = await applyRenameCall(card, writes);
      rename.mockRestore();
      expect(applied).toMatchObject({ outcome: 'refused' });
      expect(owner().canUndo(card.id)).toBe(false);
    });

    it('stops before an item whose name changed during an earlier write, and names it as unsaved', async () => {
      const card = await call(several);
      setName.mockImplementationOnce(() => designNames.set('vice', 'Renamed by hand'));
      const applied = await applyRenameCall(card, writes);
      expect(applied).toMatchObject({
        outcome: 'applied',
        to: 'Garage drawer',
        unsaved: [
          { kind: 'design', from: 'Vice Grips', to: 'Vice Grips 5' },
          { kind: 'layout', from: 'Garage', to: 'Shed' },
        ],
      });
      expect([designNames.get('vice'), entryName('garage')]).toEqual(['Renamed by hand', 'Garage']);
    });

    it('keeps a name changed by hand during an earlier restore', async () => {
      const card = await call(several);
      await applyRenameCall(card, writes);
      // A header edit of the open layout: the live name moves before autosave writes the entry.
      const rename = vi.spyOn(renamer, 'rename').mockImplementationOnce((id, name) => {
        designNames.set(id, name);
        useLayoutStore.setState((state) => ({ layout: { ...state.layout, name: 'Desk by hand' } }));
        return Promise.resolve(ok(true));
      });
      owner().undo(card.id);
      await vi.waitFor(() => expect(designNames.get('vice')).toBe('Vice Grips'));
      await new Promise((resolve) => setTimeout(resolve, 0));
      rename.mockRestore();
      expect(useLayoutStore.getState().layout.name).toBe('Desk by hand');
      expect(entryName('garage')).toBe('Garage');
      expect(useToastStore.getState().toasts).toEqual([]);
      expect(owner().canUndo(card.id)).toBe(false);
    });

    it('tells the card when a failed restore brings Undo back', async () => {
      const card = await call(several);
      await applyRenameCall(card, writes);
      const seen: boolean[] = [];
      const stop = owner().subscribe(() => seen.push(owner().canUndo(card.id)));
      const rename = vi
        .spyOn(renamer, 'rename')
        .mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
      owner().undo(card.id);
      await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
      rename.mockRestore();
      stop();
      expect(owner().canUndo(card.id)).toBe(true);
      expect(seen.at(-1)).toBe(true);
    });

    it('keeps only the name that failed to restore, so Undo again restores it', async () => {
      const card = await call(several);
      await applyRenameCall(card, writes);
      const rename = vi
        .spyOn(renamer, 'rename')
        .mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
      owner().undo(card.id);
      await vi.waitFor(() =>
        expect(useToastStore.getState().toasts).toEqual([
          expect.objectContaining({ type: 'error' }),
        ])
      );
      rename.mockRestore();
      expect([entryName('desk'), designNames.get('vice'), entryName('garage')]).toEqual([
        'Workbench drawer',
        'Vice Grips 5',
        'Garage',
      ]);
      expect(owner().canUndo(card.id)).toBe(true);
      owner().undo(card.id);
      await vi.waitFor(() => expect(designNames.get('vice')).toBe('Vice Grips'));
      expect(owner().canUndo(card.id)).toBe(false);
    });
  });
});
