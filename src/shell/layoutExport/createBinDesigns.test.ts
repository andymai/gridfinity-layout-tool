// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({
  trackDesignCreated: () => {},
  trackEvent: () => {},
}));
import { commandBus, createCommand } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { err, ok, storageUnavailable } from '@/core/result';
import * as storage from '@/core/storage';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { Bin, DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { saveDefaultParams } from '@/features/bin-designer/storage/defaultParamsStorage';
import { closeDesignerDb } from '@/features/bin-designer/storage/designerDb';
import * as designerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { DEFAULT_TRAY_BOTTOM } from '@/features/bin-designer/types/base';
import { loadRegistry } from '@/features/bin-designer';
import type { SavedDesign } from '@/features/bin-designer';
import { marginWants } from '@/features/design-linking/domain/marginWants';
import type { MarginWants } from '@/features/design-linking/domain/marginWants';
import { followMargin } from '@/features/design-linking/hooks/followMargin';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { lentMargin } from '@/shared/utils/marginLedger';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import type { MakeOptions } from '@/features/ask-ai/adapter';
import { createBinDesigns } from './createBinDesigns';

const HERE = layoutId('here');
const OTHER = layoutId('other');
const nameEdge = (name: string): string => `${name} (drawer edge)`;

const bin = (id: string, x: number, over: Partial<Bin> = {}): Bin =>
  createTestBin({ id: binId(id), x: gridUnits(x), ...over });
const open = (bins: Bin[], id = HERE): void =>
  useLayoutStore.getState().importLayout(
    createTestLayout({
      drawer: { width: gridUnits(8), depth: gridUnits(8), height: heightUnits(12) },
      baseplateParams: {
        magnetHoles: false,
        magnetDiameter: mm(6),
        magnetDepth: mm(2),
        paddingLeft: mm(5),
        paddingRight: mm(5),
        paddingFront: mm(0),
        paddingBack: mm(0),
      },
      bins,
    }),
    id,
    'init'
  );
const linkOf = (id: string): DesignId | undefined =>
  useLayoutStore.getState().layout.bins.find((b) => b.id === id)?.linkedDesignId;
const saved = async (): Promise<SavedDesign[]> => expectOk(await designerStorage.listDesigns());
const wants = (): MarginWants => marginWants(useLayoutStore.getState().layout);
const names = async (): Promise<string[]> => (await saved()).map(({ name }) => name).sort();
const run = (options?: MakeOptions) =>
  createBinDesigns(createCqrsMutations(commandBus), nameEdge, options);
const update = (id: string, updates: Record<string, unknown>): void => {
  expectOk(commandBus.dispatch(createCommand('bin.update', { id: binId(id), updates })));
};
/** Runs `edit` as soon as the first design is saved. */
const duringSave = (edit: (made: SavedDesign) => unknown): void => {
  const save = designerStorage.saveDesign;
  vi.spyOn(designerStorage, 'saveDesign').mockImplementationOnce(async (design) => {
    const result = await save(design);
    await edit(expectOk(result));
    return result;
  });
};

beforeEach(async () => {
  localStorage.clear();
  resetAllStores();
  // The entry of the test library has no stored layout, which counts as one that uses each design.
  useLibraryStore.setState(({ library }) => ({ library: { ...library, entries: [] } }));
  await designerStorage.clearDesigns();
});
afterEach(async () => {
  vi.restoreAllMocks();
  registerLinkedSlantResolver(null);
  closeDesignerDb();
});

describe('createBinDesigns', () => {
  it('saves one design for each size, and links the bins in one undo step', async () => {
    open([bin('a', 1), bin('b', 2), bin('wide', 3, { width: gridUnits(2) })]);
    expect(await run()).toEqual({ kind: 'linked', designs: 2, bins: 3, left: 0 });
    expect(await names()).toEqual(['1×1×3 Bin', '2×1×3 Bin']);
    expect(linkOf('a')).toBeDefined();
    expect(linkOf('b')).toBe(linkOf('a'));
    expect(linkOf('wide')).not.toBe(linkOf('a'));
    expect(loadRegistry().map(({ id }) => id)).toContain(linkOf('a'));
    useHistoryStore.getState().undo();
    expect([linkOf('a'), linkOf('b'), linkOf('wide')]).toEqual([undefined, undefined, undefined]);
  });

  it('takes the same designs again after an Undo', async () => {
    open([bin('a', 1), bin('edge', 0, { extendToMargin: true })]);
    await run();
    const links = [linkOf('a'), linkOf('edge')];
    useHistoryStore.getState().undo();
    expect(await run()).toMatchObject({ kind: 'linked', bins: 2 });
    expect([linkOf('a'), linkOf('edge')]).toEqual(links);
    expect(await saved()).toHaveLength(2);
  });

  it('takes them again after the designs gave the drawer margin back', async () => {
    const reach = async (): Promise<unknown[]> =>
      (await saved())
        .map(({ params }) => [params?.overhang?.left ?? 0, params?.overhang?.right ?? 0])
        .sort();
    const lent = [
      [0, 5],
      [5, 0],
    ];
    open([
      bin('west', 0, { extendToMargin: true }),
      bin('mid', 3),
      bin('east', 7, { extendToMargin: true }),
    ]);
    registerLinkedSlantResolver(() => ({ width: 1, depth: 1, height: 3 }));
    const before = wants();
    await run();
    const ids = ['west', 'mid', 'east'];
    const links = ids.map(linkOf);
    expect(await reach()).toEqual([[0, 0], ...lent]);
    const linked = wants();
    useHistoryStore.getState().undo();
    await followMargin(linked, wants(), HERE, nameEdge);
    expect((await reach()).flat()).toEqual([0, 0, 0, 0, 0, 0]);

    expect(await run()).toMatchObject({ kind: 'linked', designs: 3, bins: 3 });
    expect(await saved()).toHaveLength(3);
    expect(new Set(ids.map(linkOf))).toEqual(new Set(links));
    await followMargin(before, wants(), HERE, nameEdge);
    expect(await reach()).toEqual([[0, 0], ...lent]);
    expect(await saved()).toHaveLength(3);
  });

  it('adds a later bin of a size to the design that the layout has for it', async () => {
    open([bin('a', 1), bin('b', 2)]);
    await run();
    update('b', { linkedDesignId: null });
    await run();
    expect(linkOf('b')).toBe(linkOf('a'));
    expect(await saved()).toHaveLength(1);
  });

  it('makes a design of its own for a layout, and numbers a name that is taken', async () => {
    open([bin('a', 1)], OTHER);
    await run();
    const first = linkOf('a');
    const elsewhere = useLayoutStore.getState().layout;
    useLibraryStore.setState(({ library }) => ({
      library: {
        ...library,
        entries: [{ id: OTHER, name: 'Other', createdAt: 1, modifiedAt: 1 } as never],
      },
    }));
    vi.spyOn(storage, 'loadLayoutResult').mockResolvedValue(ok(elsewhere));
    open([bin('a', 1)]);
    await run();
    expect(linkOf('a')).not.toBe(first);
    expect(await names()).toEqual(['1×1×3 Bin', '1×1×3 Bin 2']);
  });

  it('leaves out a design that the person made, though it is the same bin', async () => {
    open([bin('a', 1)]);
    await run();
    const [{ id }] = await saved();
    expectOk(await designerStorage.updateDesignName(id, 'Screws'));
    useHistoryStore.getState().undo();
    await run();
    expect(linkOf('a')).not.toBe(id);
  });

  it('notes the margin that a design was given for an extended bin', async () => {
    open([bin('edge', 0, { extendToMargin: true })]);
    await run();
    const id = linkOf('edge');
    expect(await names()).toEqual(['1×1×3 Bin (drawer edge)']);
    expect(id && lentMargin(id)).toMatchObject({ written: { left: 5 }, previous: { left: 0 } });
  });

  it('takes the shape of a bin as it stands', async () => {
    const cells = [0, 0, 1, 1, ...Array<0 | 1>(12).fill(1)] as (0 | 1)[];
    const size = { width: gridUnits(2), depth: gridUnits(2) };
    open([bin('l', 2, { ...size, cellMask: { cols: 4, rows: 4, cells }, halfTurned: true })]);
    await run();
    const [l] = useLayoutStore.getState().layout.bins;
    expect(l.halfTurned).toBe(false);
    expect(l.cellMask).toEqual((await saved())[0].params?.cellMask);
  });

  it('keeps nothing when a design cannot be saved', async () => {
    open([bin('a', 1), bin('wide', 3, { width: gridUnits(2) })]);
    const save = designerStorage.saveDesign;
    vi.spyOn(designerStorage, 'saveDesign')
      .mockImplementationOnce(save)
      .mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
    expect(await run()).toEqual({ kind: 'failed' });
    expect(await saved()).toEqual([]);
    expect(loadRegistry()).toEqual([]);
    expect(linkOf('a')).toBeUndefined();
  });

  it('keeps nothing when another layout opens meanwhile', async () => {
    open([bin('a', 1)]);
    duringSave(() => open([bin('a', 1)], OTHER));
    expect(await run()).toEqual({ kind: 'none', left: 0 });
    expect(linkOf('a')).toBeUndefined();
    expect(await saved()).toEqual([]);
  });

  it('links only the bins that still need the design that was made for them', async () => {
    open([bin('a', 1), bin('b', 2), bin('wide', 3, { width: gridUnits(2) })]);
    duringSave(() => {
      update('b', { height: heightUnits(6) });
      update('wide', { width: gridUnits(3) });
    });
    expect(await run()).toEqual({ kind: 'linked', designs: 1, bins: 1, left: 0 });
    expect(linkOf('a')).toBeDefined();
    expect([linkOf('b'), linkOf('wide')]).toEqual([undefined, undefined]);
    expect(await names()).toEqual(['1×1×3 Bin']);
  });

  it('links no bin to a design that another tab deleted or changed meanwhile', async () => {
    open([bin('a', 1), bin('wide', 2, { width: gridUnits(2) })]);
    await run();
    const [a, wide] = [linkOf('a'), linkOf('wide')];
    if (a === undefined || wide === undefined) throw new Error('not linked');
    useHistoryStore.getState().undo();
    useLayoutStore.setState(({ layout }) => ({
      layout: { ...layout, bins: [...layout.bins, bin('tall', 5, { height: heightUnits(6) })] },
    }));
    const other = expectOk(await designerStorage.loadDesign(wide));
    const list = designerStorage.listDesigns;
    const save = designerStorage.saveDesign;
    vi.spyOn(designerStorage, 'saveDesign').mockImplementationOnce(async (design) => {
      const result = await save(design);
      await designerStorage.deleteDesign(a);
      await save({ ...other, params: { ...other.params, width: 3 } } as typeof other);
      return result;
    });
    expect(await run()).toEqual({ kind: 'linked', designs: 1, bins: 1, left: 0 });
    expect(linkOf('tall')).toBeDefined();
    expect([linkOf('a'), linkOf('wide')]).toEqual([undefined, undefined]);
    expect(expectOk(await list()).map(({ id }) => id)).toContain(wide);
  });

  describe('with default settings that have an incomplete part', () => {
    beforeEach(() => {
      const { retentionMagnet } = DEFAULT_TRAY_BOTTOM;
      const trayBottom = { extraHeightMm: 2, retentionMagnet } as never;
      const base = { ...DEFAULT_BIN_PARAMS.base, trayBottom };
      expectOk(saveDefaultParams({ ...DEFAULT_BIN_PARAMS, base }));
    });

    it('links the bins, and takes the same designs again after an Undo', async () => {
      const ids = ['a', 'b', 'wide', 'edge'];
      open([
        bin('a', 1),
        bin('b', 2),
        bin('wide', 3, { width: gridUnits(2) }),
        bin('edge', 0, { extendToMargin: true }),
      ]);
      registerLinkedSlantResolver(() => ({ width: 1, depth: 1, height: 3 }));
      expect(await run()).toEqual({ kind: 'linked', designs: 3, bins: 4, left: 0 });
      const links = ids.map(linkOf);
      const linked = wants();
      useHistoryStore.getState().undo();
      expect(await run()).toEqual({ kind: 'linked', designs: 3, bins: 4, left: 0 });
      expect(ids.map(linkOf)).toEqual(links);

      useHistoryStore.getState().undo();
      await followMargin(linked, wants(), HERE, nameEdge);
      expect(await run()).toEqual({ kind: 'linked', designs: 3, bins: 4, left: 0 });
      expect(ids.map(linkOf)).toEqual(links);
      expect(await saved()).toHaveLength(3);
    });

    it('keeps no design that no bin took', async () => {
      open([bin('a', 1)]);
      duringSave(() => update('a', { height: heightUnits(6) }));
      expect(await run()).toEqual({ kind: 'none', left: 0 });
      expect(await saved()).toEqual([]);
    });
  });

  describe('with a new design that it cannot use', () => {
    const wide = (): Bin => bin('wide', 2, { width: gridUnits(2) });

    it('keeps one that another tab edited meanwhile', async () => {
      open([bin('a', 1), wide()]);
      const save = designerStorage.saveDesign;
      duringSave((made) => save({ ...made, params: { ...made.params, scoop: true } } as never));
      expect(await run()).toEqual({ kind: 'linked', designs: 1, bins: 1, left: 0 });
      expect(linkOf('a')).toBeUndefined();
      expect(await names()).toEqual(['1×1×3 Bin', '2×1×3 Bin']);
    });

    it('keeps one that another tab renamed, also when a later design cannot be saved', async () => {
      open([bin('a', 1), wide()]);
      duringSave((made) => designerStorage.updateDesignName(made.id, 'Screws'));
      vi.mocked(designerStorage.saveDesign).mockResolvedValueOnce(
        err(storageUnavailable('indexedDB'))
      );
      expect(await run()).toEqual({ kind: 'failed' });
      expect(await names()).toEqual(['Screws']);
      expect(loadRegistry()).toHaveLength(1);
    });

    it('keeps one that a bin of the open layout links to', async () => {
      open([bin('a', 1), wide()]);
      duringSave((made) => update('wide', { linkedDesignId: made.id, width: gridUnits(1) }));
      vi.mocked(designerStorage.saveDesign).mockResolvedValueOnce(
        err(storageUnavailable('indexedDB'))
      );
      expect(await run()).toEqual({ kind: 'failed' });
      expect((await saved()).map(({ id }) => id)).toEqual([linkOf('wide')]);
    });

    it('keeps one that another stored layout links to', async () => {
      open([bin('a', 1)]);
      duringSave((made) => {
        useLibraryStore.setState(({ library }) => ({
          library: {
            ...library,
            entries: [{ id: OTHER, name: 'Other', createdAt: 1, modifiedAt: 2 } as never],
          },
        }));
        vi.spyOn(storage, 'loadLayoutResult').mockResolvedValue(
          ok(createTestLayout({ bins: [bin('b', 1, { linkedDesignId: made.id })] }))
        );
        update('a', { height: heightUnits(6) });
      });
      expect(await run()).toEqual({ kind: 'none', left: 0 });
      expect(await names()).toEqual(['1×1×3 Bin']);
    });

    it('deletes one that only got its picture meanwhile', async () => {
      open([bin('a', 1)]);
      duringSave(async (made) => {
        await designerStorage.updateDesignThumbnail(made.id, 'data:image/png;base64,AA');
        update('a', { height: heightUnits(6) });
      });
      expect(await run()).toEqual({ kind: 'none', left: 0 });
      expect(await saved()).toEqual([]);
    });
  });

  it('makes nothing for a shared room, whose other members would not get the designs', async () => {
    open([bin('a', 1)]);
    useLibraryStore.setState(({ library }) => ({
      library: {
        ...library,
        activeLayoutId: HERE,
        entries: [
          { id: HERE, name: 'Here', cloudShare: { id: 'room', permission: 'edit' } } as never,
        ],
      },
    }));
    expect(await run()).toEqual({ kind: 'none', left: 0 });
    expect(await saved()).toEqual([]);
  });

  it('counts the bins with no possible design as they are after the save', async () => {
    open([bin('a', 1), bin('low', 2, { height: heightUnits(0.5) })]);
    duringSave(() => update('low', { height: heightUnits(6) }));
    // The bin can have a design now, so the button for it has to stay.
    expect(await run()).toEqual({ kind: 'linked', designs: 1, bins: 1, left: 0 });
    expect(linkOf('low')).toBeUndefined();
  });

  it('does nothing for a layout with no bin to design', async () => {
    open([]);
    expect(await run()).toEqual({ kind: 'none', left: 0 });
    open([bin('low', 1, { height: heightUnits(0.5) })]);
    expect(await run()).toEqual({ kind: 'none', left: 1 });
    expect(await saved()).toEqual([]);
  });

  it('links nothing and keeps no design when Stop comes during the save', async () => {
    open([bin('a', 0), bin('b', 2, { width: gridUnits(2) })]);
    const stop = new AbortController();
    duringSave(() => stop.abort());
    await expect(run({ signal: stop.signal })).rejects.toThrow();
    expect(await saved()).toEqual([]);
    expect([linkOf('a'), linkOf('b')]).toEqual([undefined, undefined]);
  });

  describe('for a card that showed the plan', () => {
    const wide = (): Bin => bin('wide', 2, { width: gridUnits(2) });

    it('asks after the last save whether the plan still holds, and keeps nothing when it does not', async () => {
      open([bin('a', 1), wide()]);
      const isCurrent = vi.fn(() => useLayoutStore.getState().layout.bins.length === 2);
      duringSave(() =>
        useLayoutStore
          .getState()
          .importLayout({ ...useLayoutStore.getState().layout, bins: [bin('a', 1)] }, HERE, 'init')
      );
      expect(await run({ isCurrent })).toEqual({ kind: 'none', left: 0 });
      expect(isCurrent).toHaveBeenCalledOnce();
      expect(linkOf('a')).toBeUndefined();
      expect(await saved()).toEqual([]);
    });

    it('links no bin when one of the designs changed in another tab', async () => {
      open([bin('a', 1), wide()]);
      const save = designerStorage.saveDesign;
      duringSave((made) => save({ ...made, params: { ...made.params, scoop: true } } as never));
      expect(await run({ isCurrent: () => true })).toEqual({ kind: 'none', left: 0 });
      expect([linkOf('a'), linkOf('wide')]).toEqual([undefined, undefined]);
    });

    it('tells when the links are made, before it deletes the designs that no bin took', async () => {
      open([bin('a', 1), wide()]);
      duringSave(() => update('wide', { width: gridUnits(3) }));
      const remove = vi.spyOn(designerStorage, 'deleteDesign');
      const onLinked = vi.fn(() => {
        expect(linkOf('a')).toBeDefined();
        expect(remove).not.toHaveBeenCalled();
      });
      expect(await run({ onLinked })).toMatchObject({ kind: 'linked', bins: 1 });
      expect(onLinked).toHaveBeenCalledOnce();
      expect(remove).toHaveBeenCalledOnce();
    });

    it('tells nothing when no bin took a design', async () => {
      open([bin('a', 1)]);
      const onLinked = vi.fn();
      await run({ isCurrent: () => false, onLinked });
      expect(onLinked).not.toHaveBeenCalled();
    });
  });
});
