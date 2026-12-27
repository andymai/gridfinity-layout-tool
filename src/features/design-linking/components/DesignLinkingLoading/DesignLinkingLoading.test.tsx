import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layoutId } from '@/core/types';
import type { Bin, DesignId } from '@/core/types';
import {
  announceSavedDesign,
  loadDesign,
  queueDesignWrite,
  registerDesign,
  saveDesign,
  writeDesignParams,
} from '@/features/bin-designer';
import type { BinParams } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import {
  _resetDesignSaveGate,
  settleDesignSaves,
  trackDesignWrite,
} from '@/features/bin-designer/hooks/designSaveGate';
import { createVariant } from '@/features/bin-designer/storage/DesignerStorage';
import { loadRegistry, removeRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import * as MutationsContext from '@/shared/contexts/MutationsContext';
import { emitLinkedBinResize } from '@/shared/events/linkedBinResize';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { useBinResizedListener } from '../../hooks/useBinResizedListener';
import { useDesignSavedListener } from '../../hooks/useDesignSavedListener';
import { useRestoredSizes } from '../../hooks/useRestoredSizes';
import { DesignLinkingLoading } from './DesignLinkingLoading';

vi.mock('@/shared/contexts/MutationsContext', () => ({ useMutations: vi.fn() }));

function Listeners() {
  useDesignSavedListener();
  useBinResizedListener();
  useRestoredSizes();
  return null;
}

const SIZE = { width: 2, depth: 2, height: 3 };

describe('a resize of a linked bin while the listeners load', () => {
  let id: DesignId;

  beforeEach(async () => {
    resetAllStores();
    _resetDesignSaveGate();
    registerLinkedSlantResolver((wanted) => loadRegistry().find((ref) => ref.id === wanted));
    vi.mocked(MutationsContext.useMutations).mockReturnValue(createCqrsMutations(commandBus));
    const design = expectOk(
      await saveDesign({
        name: 'Tray',
        params: { ...DEFAULT_BIN_PARAMS, ...SIZE },
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    id = design.id;
    registerDesign(design);
    const linked = (name: string, x: number) =>
      createTestBin({
        id: binId(name),
        x: gridUnits(x),
        width: gridUnits(SIZE.width),
        depth: gridUnits(SIZE.depth),
        height: heightUnits(SIZE.height),
        linkedDesignId: id,
      });
    useLayoutStore.setState({
      activeLayoutId: layoutId('open'),
      layout: createTestLayout({
        drawer: { width: gridUnits(30), depth: gridUnits(20), height: heightUnits(12) },
        bins: [linked('a', 0), linked('b', 6)],
      }),
    });
    return () => registerLinkedSlantResolver(null);
  });

  function resize(name: string, size: Partial<typeof SIZE>): void {
    const bin = useLayoutStore.getState().layout.bins.find((b) => b.id === binId(name));
    if (bin === undefined) throw new Error(`no bin ${name}`);
    const { width, depth, height } = { ...bin, ...size };
    expectOk(
      createCqrsMutations(commandBus).updateBin(bin.id, {
        width: gridUnits(width),
        depth: gridUnits(depth),
        height: heightUnits(height),
      })
    );
    emitLinkedBinResize(bin, { width, depth, height });
  }

  function unlink(name: string): void {
    expectOk(createCqrsMutations(commandBus).updateBin(binId(name), { linkedDesignId: null }));
  }

  function turn(name: string): void {
    const bin = useLayoutStore.getState().layout.bins.find((b) => b.id === binId(name));
    if (bin === undefined) throw new Error(`no bin ${name}`);
    const { width, depth } = bin;
    expectOk(createCqrsMutations(commandBus).updateBin(bin.id, { width: depth, depth: width }));
  }

  /** Links the bins to an imported model of their own size, but for `size`. */
  async function linkModel({
    height = 3,
    ...size
  }: { readonly width?: number; readonly height?: number } = {}): Promise<DesignId> {
    const model = expectOk(
      await saveDesign({
        name: 'Scanned tray',
        thumbnail: null,
        exportFileNameConfig: null,
        kind: 'importedMesh',
        envelope: { width: 2, depth: 2, gridUnitMm: 42, ...size },
        structure: { kind: 'importedMesh', heightUnits: height },
      } as unknown as Parameters<typeof saveDesign>[0])
    );
    registerDesign(model);
    const { layout } = useLayoutStore.getState();
    const bins = layout.bins.map((bin) => ({ ...bin, linkedDesignId: model.id }));
    useLayoutStore.setState({ layout: { ...layout, bins } });
    return model.id;
  }

  const openOther = (bins: Bin[] = []): void =>
    useLayoutStore.getState().importLayout(createTestLayout({ bins }), layoutId('other'), 'init');

  /** Runs `meanwhile` with the stand-in on screen, then puts the listeners in its place. */
  async function load(meanwhile: () => void | Promise<void>): Promise<() => void> {
    const { rerender, unmount } = render(<DesignLinkingLoading />);
    await act(async () => meanwhile());
    rerender(<Listeners />);
    await act(settleDesignSaves);
    return unmount;
  }

  const sizes = () =>
    useLayoutStore.getState().layout.bins.map(({ width, depth }) => [width, depth]);
  const stored = async () => {
    const params = expectOk(await loadDesign(id)).params;
    return [params?.width, params?.depth];
  };

  it('gives the new size to the design and to its other bins', async () => {
    await load(() => resize('a', { width: 3 }));

    expect(await stored()).toEqual([3, 2]);
    await waitFor(() =>
      expect(sizes()).toEqual([
        [3, 2],
        [3, 2],
      ])
    );
  });

  it('keeps every one of several resizes', async () => {
    await load(() => {
      resize('a', { width: 3 });
      resize('a', { width: 4 });
      resize('b', { depth: 3 });
    });

    expect(await stored()).toEqual([4, 3]);
    await waitFor(() =>
      expect(sizes()).toEqual([
        [4, 3],
        [4, 3],
      ])
    );
  });

  it('follows the layout when the last resize was undone', async () => {
    await load(() => {
      resize('a', { width: 3 });
      resize('a', { width: 4 });
      useHistoryStore.getState().undo();
    });

    expect(await stored()).toEqual([3, 2]);
  });

  it('leaves the design alone when its only resize was undone', async () => {
    await load(() => {
      resize('a', { width: 3 });
      useHistoryStore.getState().undo();
    });

    expect(await stored()).toEqual([2, 2]);
    expect(sizes()).toEqual([
      [2, 2],
      [2, 2],
    ]);
  });

  it('keeps a resize of a bin that was turned after it', async () => {
    await load(() => {
      resize('a', { width: 3 });
      turn('a');
    });

    expect(await stored()).toEqual([3, 2]);
  });

  it('lets the newest resize win over one of another bin', async () => {
    await load(() => {
      resize('a', { width: 3 });
      resize('b', { width: 4 });
      resize('a', { width: 5 });
    });

    expect(await stored()).toEqual([5, 2]);
  });

  it('counts a resize after an undo from the size that the undo gave back', async () => {
    await load(() => {
      resize('a', { width: 3 });
      resize('a', { width: 4 });
      useHistoryStore.getState().undo();
      resize('a', { depth: 3 });
    });

    expect(await stored()).toEqual([3, 3]);
    await waitFor(() =>
      expect(sizes()).toEqual([
        [3, 3],
        [3, 3],
      ])
    );
  });

  it('keeps a resize that was undone and redone', async () => {
    await load(() => {
      resize('a', { width: 3 });
      useHistoryStore.getState().undo();
      useHistoryStore.getState().redo();
    });

    expect(await stored()).toEqual([3, 2]);
  });

  it('takes the design along when a resize that was undone early is redone later', async () => {
    await load(() => {
      resize('a', { width: 3 });
      useHistoryStore.getState().undo();
    });
    await act(async () => useHistoryStore.getState().redo());
    await act(settleDesignSaves);

    expect(await stored()).toEqual([3, 2]);
  });

  it('takes the design along at a redo after a visit to the designer too', async () => {
    const leave = await load(() => {
      resize('a', { width: 3 });
      useHistoryStore.getState().undo();
    });
    leave();
    render(<Listeners />);
    await act(async () => useHistoryStore.getState().redo());
    await act(settleDesignSaves);

    expect(await stored()).toEqual([3, 2]);
  });

  it('leaves out an undone resize when the next edit is not a redo', async () => {
    await load(() => {
      resize('a', { width: 3 });
      useHistoryStore.getState().undo();
      expectOk(createCqrsMutations(commandBus).updateBin(binId('a'), { label: 'Screws' }));
    });

    expect(await stored()).toEqual([2, 2]);
  });

  it('keeps the width of one bin and the depth of another', async () => {
    await load(() => {
      resize('a', { width: 3 });
      resize('b', { width: 4 });
      resize('a', { depth: 3 });
    });

    expect(await stored()).toEqual([4, 3]);
  });

  it('keeps the width of one bin and the depth of another for an imported model', async () => {
    const model = await linkModel();
    await load(() => {
      resize('a', { width: 3 });
      resize('b', { width: 4 });
      resize('a', { depth: 3 });
    });

    await waitFor(() =>
      expect(sizes()).toEqual([
        [4, 3],
        [4, 3],
      ])
    );
    expect(expectOk(await loadDesign(model)).envelope).toMatchObject({ width: 4, depth: 3 });
  });

  it('keeps a resize back to the first size', async () => {
    await load(() => {
      resize('a', { width: 3 });
      resize('b', { width: 4 });
      resize('a', { width: 2 });
    });

    expect(await stored()).toEqual([2, 2]);
    await waitFor(() =>
      expect(sizes()).toEqual([
        [2, 2],
        [2, 2],
      ])
    );
  });

  it('keeps the design in its own axes when a turned bin gets a new height', async () => {
    await load(() => {
      resize('a', { width: 4 });
      turn('a');
      resize('a', { height: 5 });
    });

    expect(await stored()).toEqual([4, 2]);
    expect(expectOk(await loadDesign(id)).params?.height).toBe(5);
  });

  it('takes a resize along the new axes when the bin was turned after an earlier one', async () => {
    await load(() => {
      resize('a', { width: 4 });
      turn('a');
      resize('a', { width: 3 });
    });

    expect(await stored()).toEqual([4, 3]);
    expect(sizes()[0]).toEqual([3, 4]);
  });

  it('leaves a bin turned that was turned after its resizes', async () => {
    await load(() => {
      resize('a', { width: 5 });
      resize('a', { width: 3 });
      resize('a', { width: 4 });
      turn('a');
    });

    expect(await stored()).toEqual([4, 2]);
    expect(sizes()[0]).toEqual([2, 4]);
  });

  it('keeps a valid size that follows one past the limits', async () => {
    const { wallPattern } = DEFAULT_BIN_PARAMS;
    const params = {
      ...DEFAULT_BIN_PARAMS,
      ...SIZE,
      wallPattern: { ...wallPattern, enabled: true },
    };
    registerDesign(expectOk(await writeDesignParams(id, params)).saved);
    await load(() => {
      resize('b', { width: 17 });
      resize('b', { width: 3 });
    });

    expect(await stored()).toEqual([3, 2]);
    await waitFor(() =>
      expect(sizes()).toEqual([
        [3, 2],
        [3, 2],
      ])
    );
  });

  it('puts a bin back to its first size when two sizes in a row are past the limits', async () => {
    const { wallPattern } = DEFAULT_BIN_PARAMS;
    const params = {
      ...DEFAULT_BIN_PARAMS,
      ...SIZE,
      wallPattern: { ...wallPattern, enabled: true },
    };
    registerDesign(expectOk(await writeDesignParams(id, params)).saved);
    await load(() => {
      resize('b', { width: 17 });
      resize('b', { width: 18 });
    });

    expect(await stored()).toEqual([2, 2]);
    expect(sizes()).toEqual([
      [2, 2],
      [2, 2],
    ]);
  });

  it('puts a bin back as it stands when it was turned between two sizes past the limits', async () => {
    const { wallPattern } = DEFAULT_BIN_PARAMS;
    const params = {
      ...DEFAULT_BIN_PARAMS,
      ...SIZE,
      width: 3,
      wallPattern: { ...wallPattern, enabled: true },
    };
    resize('a', { width: 3 });
    resize('b', { width: 3 });
    registerDesign(expectOk(await writeDesignParams(id, params)).saved);
    await load(() => {
      resize('b', { width: 17 });
      turn('b');
      resize('b', { width: 4 });
    });

    expect(await stored()).toEqual([3, 2]);
    expect(sizes()).toEqual([
      [3, 2],
      [2, 3],
    ]);
  });

  it('counts a turned bin as upright once its size is square', async () => {
    const params = { ...DEFAULT_BIN_PARAMS, ...SIZE, depth: 3 };
    registerDesign(expectOk(await writeDesignParams(id, params)).saved);
    resize('a', { width: 3 });
    await load(() => {
      resize('a', { depth: 3 });
      resize('a', { width: 4 });
    });

    expect(await stored()).toEqual([4, 3]);
  });

  it('prefers a size that the closing designer is still saving', async () => {
    await load(() => {
      resize('a', { width: 3 });
      const save = async (): Promise<boolean> => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        const params = { ...DEFAULT_BIN_PARAMS, ...SIZE, width: 5 };
        registerDesign(expectOk(await writeDesignParams(id, params)).saved);
        return true;
      };
      trackDesignWrite(save());
    });

    expect(await stored()).toEqual([5, 2]);
    expect(sizes()).toEqual([
      [5, 2],
      [5, 2],
    ]);
  });

  it('keeps a resize in a layout that is no longer open', async () => {
    await load(() => {
      resize('a', { width: 3 });
      openOther();
    });

    expect(await stored()).toEqual([3, 2]);
  });

  it('leaves the design alone when its resize was undone before its layout closed', async () => {
    await load(() => {
      resize('a', { width: 3 });
      useHistoryStore.getState().undo();
      openOther();
    });

    expect(await stored()).toEqual([2, 2]);
  });

  it('knows the turn of a bin from before its layout closed and opened again', async () => {
    await load(() => {
      resize('a', { width: 4 });
      turn('a');
      resize('a', { width: 3 });
      const { layout } = useLayoutStore.getState();
      openOther();
      useLayoutStore.getState().importLayout(layout, layoutId('open'), 'init');
      resize('a', { depth: 5 });
    });

    expect(await stored()).toEqual([5, 3]);
  });

  it('takes no turn from the bin with the same id in another layout', async () => {
    const params = { ...DEFAULT_BIN_PARAMS, ...SIZE, depth: 3 };
    registerDesign(expectOk(await writeDesignParams(id, params)).saved);
    resize('a', { depth: 3 });
    await load(() => {
      const { bins } = useLayoutStore.getState().layout;
      resize('a', { width: 4 });
      openOther(bins);
      turn('a');
      resize('a', { depth: 5 });
    });

    expect(await stored()).toEqual([5, 3]);
  });

  it('gives the size to every bin of a copy of the layout that opened since', async () => {
    await load(() => {
      const { bins } = useLayoutStore.getState().layout;
      resize('a', { width: 3 });
      openOther(bins);
    });

    expect(await stored()).toEqual([3, 2]);
    await waitFor(() =>
      expect(sizes()).toEqual([
        [3, 2],
        [3, 2],
      ])
    );
  });

  it('prefers a size that the design got after the resize', async () => {
    await load(async () => {
      resize('a', { width: 3 });
      const params = { ...DEFAULT_BIN_PARAMS, ...SIZE, width: 5 };
      registerDesign(expectOk(await writeDesignParams(id, params)).saved);
    });

    expect(await stored()).toEqual([5, 2]);
    expect(sizes()).toEqual([
      [5, 2],
      [5, 2],
    ]);
  });

  it('keeps the bin at its new size when the closing designer saves another setting', async () => {
    await load(() => {
      resize('a', { width: 3 });
      const save = async (): Promise<boolean> => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        const params = { ...DEFAULT_BIN_PARAMS, ...SIZE, wallThickness: 1.6 };
        announceSavedDesign(expectOk(await writeDesignParams(id, params)).saved);
        return true;
      };
      trackDesignWrite(save());
    });

    expect(await stored()).toEqual([3, 2]);
    await waitFor(() =>
      expect(sizes()).toEqual([
        [3, 2],
        [3, 2],
      ])
    );
  });

  it('keeps a resize of a design that the registry got to know after it', async () => {
    const design = expectOk(await loadDesign(id));
    removeRegistryEntry(id);
    await load(() => {
      resize('a', { width: 3 });
      registerDesign(design);
    });

    expect(await stored()).toEqual([3, 2]);
  });

  describe('of a design that got another side since', () => {
    const save = async (side: Partial<BinParams>): Promise<void> => {
      const { params } = expectOk(await loadDesign(id));
      const next = { ...DEFAULT_BIN_PARAMS, ...params, ...side };
      registerDesign(expectOk(await writeDesignParams(id, next)).saved);
    };

    it('keeps both', async () => {
      await load(async () => {
        resize('a', { depth: 3 });
        await save({ width: 5 });
      });

      expect(await stored()).toEqual([5, 3]);
    });

    it('keeps them also when another resize follows', async () => {
      await load(async () => {
        resize('a', { width: 3 });
        await save({ depth: 5 });
        resize('a', { height: 4 });
      });

      expect(await stored()).toEqual([3, 5]);
      expect(expectOk(await loadDesign(id)).params?.height).toBe(4);
    });

    it('keeps them of a turned bin', async () => {
      await save({ width: 4 });
      useLayoutStore.setState(({ layout }) => ({
        layout: {
          ...layout,
          bins: layout.bins.map((bin) => ({ ...bin, width: gridUnits(2), depth: gridUnits(4) })),
        },
      }));
      await load(async () => {
        resize('a', { depth: 6 });
        await save({ depth: 3 });
      });

      expect(await stored()).toEqual([6, 3]);
    });

    it('lets the design win where both changed the same side', async () => {
      await load(async () => {
        resize('a', { width: 3 });
        await save({ width: 5 });
        resize('a', { depth: 4 });
      });

      expect(await stored()).toEqual([5, 4]);
    });

    it('keeps the new height of an imported model', async () => {
      const model = await linkModel();
      await load(async () => {
        resize('a', { width: 3 });
        const design = expectOk(await loadDesign(model));
        const structure = { kind: 'importedMesh', heightUnits: 6 };
        registerDesign(
          expectOk(
            await saveDesign({ ...design, structure } as unknown as Parameters<
              typeof saveDesign
            >[0])
          )
        );
      });

      const { envelope, structure } = expectOk(await loadDesign(model));
      expect(envelope).toMatchObject({ width: 3, depth: 2 });
      expect(structure).toMatchObject({ heightUnits: 6 });
    });
  });

  describe('of a bin that does not have the size of its design yet', () => {
    const wider = (params: Partial<BinParams> = {}): BinParams => ({
      ...DEFAULT_BIN_PARAMS,
      ...SIZE,
      width: 5,
      ...params,
    });
    const store = async (params: BinParams): Promise<void> => {
      registerDesign(expectOk(await writeDesignParams(id, params)).saved);
    };
    const withPattern = { wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true } };
    const everyBin = (width: number, depth: number) => [
      [width, depth],
      [width, depth],
    ];

    it('changes only the side that the resize changed', async () => {
      await store(wider());
      await load(() => resize('a', { depth: 3 }));

      expect(await stored()).toEqual([5, 3]);
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 3)));
    });

    it('gives the design its own size back at an undo', async () => {
      await store(wider());
      await load(() => resize('a', { depth: 3 }));
      await act(async () => useHistoryStore.getState().undo());
      await act(settleDesignSaves);

      expect(await stored()).toEqual([5, 2]);
      expect(sizes()).toEqual(everyBin(5, 2));
    });

    it('keeps that size at the first resize after the undo', async () => {
      await store(wider());
      await load(() => resize('a', { depth: 3 }));
      await act(async () => useHistoryStore.getState().undo());
      await act(settleDesignSaves);
      await act(async () => resize('a', { depth: 4 }));
      await act(settleDesignSaves);

      expect(await stored()).toEqual([5, 4]);
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 4)));
    });

    it('has every bin on the size of the design at each undo and redo', async () => {
      await store(wider());
      await load(() => {
        resize('a', { depth: 3 });
        resize('b', { height: 5 });
        resize('a', { depth: 4 });
      });
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 4)));
      const go = async (way: 'undo' | 'redo'): Promise<void> => {
        await act(async () => useHistoryStore.getState()[way]());
        await act(settleDesignSaves);
      };
      for (const [way, depth] of [
        ['undo', 3],
        ['undo', 3],
        ['undo', 2],
        ['redo', 3],
        ['redo', 3],
        ['redo', 4],
      ] as const) {
        await go(way);
        expect(await stored()).toEqual([5, depth]);
        expect(sizes()).toEqual(everyBin(5, depth));
      }
    });

    it('gives an imported model its own size back at an undo', async () => {
      const model = await linkModel({ width: 5 });
      await load(() => resize('a', { depth: 3 }));
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 3)));
      await act(async () => useHistoryStore.getState().undo());
      await act(settleDesignSaves);

      expect(expectOk(await loadDesign(model)).envelope).toMatchObject({ width: 5, depth: 2 });
      expect(sizes()).toEqual(everyBin(5, 2));
    });

    it.each([
      ['the side that they change', { width: 7 }, [7, 2]],
      ['the other side', { depth: 3 }, [8, 3]],
    ])('sees two resizes of a turned bin when the design gets %s', async (_side, saved, size) => {
      await store(wider({ width: 4 }));
      useLayoutStore.setState(({ layout }) => ({
        layout: {
          ...layout,
          bins: layout.bins.map((bin) => ({ ...bin, width: gridUnits(2), depth: gridUnits(4) })),
        },
      }));
      await load(async () => {
        resize('a', { depth: 6 });
        resize('a', { depth: 8 });
        await store(wider({ width: 4, ...saved }));
      });

      expect(await stored()).toEqual(size);
    });

    it('sees a resize of a bin that stands as before a turn and a resize again', async () => {
      await store(wider({ width: 4 }));
      const { layout } = useLayoutStore.getState();
      const bins = layout.bins.map((bin) => ({ ...bin, width: gridUnits(4) }));
      useLayoutStore.setState({ layout: { ...layout, bins } });
      await load(async () => {
        turn('a');
        resize('a', { depth: 6 });
        for (let i = 0; i < 2; i += 1) useHistoryStore.getState().undo();
        resize('a', { width: 5 });
        await store(wider({ width: 7 }));
      });

      expect(await stored()).toEqual([7, 2]);
    });

    it('leaves a bin alone that was unlinked since', async () => {
      await store(wider());
      await load(() => {
        resize('a', { depth: 3 });
        unlink('a');
        resize('a', { width: 4 });
      });

      expect(await stored()).toEqual([5, 3]);
      await waitFor(() =>
        expect(sizes()).toEqual([
          [4, 3],
          [5, 3],
        ])
      );
    });

    const step = async (way: 'undo' | 'redo'): Promise<void> => {
      await act(async () => useHistoryStore.getState()[way]());
      await act(settleDesignSaves);
    };

    it.each(['a bin design', 'an imported model'])(
      'keeps a later resize to the size from before at its redo, with %s',
      async (kind) => {
        await store(wider());
        const model = kind === 'a bin design' ? undefined : await linkModel({ width: 5 });
        const designSize = async () => {
          if (model === undefined) return stored();
          const { envelope } = expectOk(await loadDesign(model));
          return [envelope?.width, envelope?.depth];
        };
        await load(() => resize('a', { depth: 3 }));
        await waitFor(() => expect(sizes()).toEqual(everyBin(5, 3)));
        await act(async () => resize('b', { width: 2 }));
        await act(settleDesignSaves);
        for (const [way, width, depth] of [
          ['undo', 5, 3],
          ['undo', 5, 2],
          ['redo', 5, 3],
          ['redo', 2, 3],
        ] as const) {
          await step(way);
          expect(await designSize()).toEqual([width, depth]);
          expect(sizes()).toEqual(everyBin(width, depth));
        }
      }
    );

    it('gives a bin that turned there and back the size at a redo', async () => {
      await store(wider({ width: 4 }));
      const { layout } = useLayoutStore.getState();
      const bins = layout.bins.map((bin) => ({ ...bin, width: gridUnits(4) }));
      useLayoutStore.setState({ layout: { ...layout, bins } });
      await load(() => {
        resize('b', { width: 5 });
        turn('a');
        turn('a');
        for (let i = 0; i < 2; i += 1) useHistoryStore.getState().undo();
      });
      for (let i = 0; i < 2; i += 1) await step('redo');

      expect(await stored()).toEqual([5, 2]);
      expect(sizes()).toEqual(everyBin(5, 2));
    });

    it('keeps the turn of a bin over undo and redo', async () => {
      await store(wider());
      const { layout } = useLayoutStore.getState();
      const bins = layout.bins.map((bin) => ({ ...bin, width: gridUnits(4) }));
      useLayoutStore.setState({ layout: { ...layout, bins } });
      await load(() => {
        resize('b', { depth: 1 });
        turn('b');
        resize('b', { height: 5 });
      });
      await act(async () => resize('b', { depth: 6 }));
      await act(settleDesignSaves);
      for (const way of ['undo', 'undo', 'redo', 'redo'] as const) await step(way);

      expect(await stored()).toEqual([6, 1]);
      expect(sizes()).toEqual([
        [6, 1],
        [1, 6],
      ]);
    });

    it('adds up several resizes', async () => {
      await store(wider());
      await load(() => {
        resize('a', { depth: 3 });
        resize('b', { height: 5 });
        resize('a', { depth: 4 });
      });

      expect(await stored()).toEqual([5, 4]);
      expect(expectOk(await loadDesign(id)).params?.height).toBe(5);
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 4)));
    });

    it.each([1, 2])('leaves the design alone after %s times there and back', async (times) => {
      await store(wider());
      await load(() => {
        for (let i = 0; i < times; i += 1) {
          resize('a', { depth: 3 });
          resize('a', { depth: 2 });
        }
      });

      expect(await stored()).toEqual([5, 2]);
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 2)));
    });

    it('takes a side back that another bin changed before', async () => {
      await store(wider());
      await load(() => {
        resize('a', { depth: 3 });
        resize('b', { depth: 4 });
        resize('b', { depth: 2 });
      });

      expect(await stored()).toEqual([5, 2]);
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 2)));
    });

    it('keeps the sides that the bin left alone since a refused size', async () => {
      await store(wider(withPattern));
      await load(() => {
        resize('b', { width: 17 });
        resize('b', { width: 2, depth: 3 });
      });

      expect(await stored()).toEqual([5, 3]);
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 3)));
    });

    it.each(['a', 'b'])('keeps them also when %s had a resize stored before', async (first) => {
      await store(wider(withPattern));
      await load(() => {
        resize(first, { depth: 3 });
        resize('b', { width: 17 });
        resize('b', { width: 2, depth: 4 });
      });

      expect(await stored()).toEqual([5, 4]);
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 4)));
    });

    it('adds no undo step for the bins that a refused size leaves behind', async () => {
      await store(wider(withPattern));
      await load(() => {
        resize('a', { depth: 3 });
        resize('b', { width: 17 });
      });
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 3)));

      expect(useHistoryStore.getState().past).toHaveLength(2);
      await act(async () => useHistoryStore.getState().undo());
      await act(settleDesignSaves);
      expect(sizes()).toEqual(everyBin(5, 3));
      await act(async () => useHistoryStore.getState().undo());
      await act(settleDesignSaves);
      expect(sizes()).toEqual(everyBin(5, 2));
      expect(await stored()).toEqual([5, 2]);
    });

    it('puts the bins on the size of the design when a refused size is undone', async () => {
      await store(wider(withPattern));
      await load(() => resize('b', { width: 17 }));
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 2)));
      await act(async () => useHistoryStore.getState().undo());
      await act(settleDesignSaves);

      expect(sizes()).toEqual(everyBin(5, 2));
      expect(await stored()).toEqual([5, 2]);
    });

    it('does so also when the design has that size already', async () => {
      await store(wider());
      await load(() => resize('a', { depth: 3 }));
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 3)));
      const { saved } = expectOk(await writeDesignParams(id, wider()));
      act(() => announceSavedDesign(saved));
      expect(sizes()).toEqual(everyBin(5, 2));
      for (let step = 0; step < 2; step += 1) {
        await act(async () => useHistoryStore.getState().undo());
        await act(settleDesignSaves);
      }

      expect(await stored()).toEqual([5, 2]);
      expect(sizes()).toEqual(everyBin(5, 2));
    });

    it('takes the bins of a variant along with an undo', async () => {
      await store(wider());
      const variant = expectOk(await createVariant(id, 'Tray, tall', {}));
      registerDesign(variant);
      useLayoutStore.setState(({ layout }) => ({
        layout: {
          ...layout,
          bins: layout.bins.map((bin) =>
            bin.id === binId('b') ? { ...bin, linkedDesignId: variant.id } : bin
          ),
        },
      }));
      await load(() => {
        resize('a', { depth: 3 });
        resize('b', { height: 5 });
      });
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 3)));
      for (const depth of [3, 2]) {
        await act(async () => useHistoryStore.getState().undo());
        await act(settleDesignSaves);
        expect(sizes()).toEqual(everyBin(5, depth));
      }

      expect(expectOk(await loadDesign(variant.id)).params).toMatchObject({ width: 5, depth: 2 });
    });

    describe('when the end support of a slant has no room', () => {
      /** The support of a 12 high bin reaches another bin, seen at once or once the design is stored. */
      async function blockSupport(seen: string, onStored = (): void => {}): Promise<void> {
        await store(wider({ width: 3, depth: 1, height: 6 }));
        registerLinkedSlantResolver((wanted) => {
          const facts = loadRegistry().find((ref) => ref.id === wanted);
          return facts && { ...facts, config: { angleDeg: 45, side: 'back', endSupport: true } };
        });
        const { layout } = useLayoutStore.getState();
        const bins = layout.bins.map((bin) => ({
          ...bin,
          depth: gridUnits(1),
          height: heightUnits(6),
        }));
        const behind = createTestBin({ id: binId('behind'), x: gridUnits(2), y: gridUnits(2) });
        const block = (): void =>
          useLayoutStore.setState((state) => ({
            layout: { ...state.layout, bins: [...state.layout.bins, behind] },
          }));
        useLayoutStore.setState({ layout: { ...layout, bins } });
        if (seen === 'at once') {
          block();
          return;
        }
        const { put } = IDBObjectStore.prototype;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
          this: IDBObjectStore,
          row: unknown
        ) {
          const request = put.call(this, row);
          request.transaction?.addEventListener('complete', () => {
            block();
            onStored();
          });
          return request;
        });
        onTestFinished(() => void spy.mockRestore());
      }
      const allSizes = async () => {
        const { params } = expectOk(await loadDesign(id));
        return [
          params,
          ...useLayoutStore.getState().layout.bins.filter((bin) => bin.linkedDesignId === id),
        ].map((size) => [size?.width, size?.depth, size?.height]);
      };
      const all = (...size: number[]) => [size, size, size];

      it.each(['at once', 'once stored'])('keeps the size of the design, seen %s', async (seen) => {
        await blockSupport(seen);
        await load(() => resize('a', { height: 12 }));

        await waitFor(async () => expect(await allSizes()).toEqual(all(3, 1, 6)));
      });

      it('keeps it also on the way back', async () => {
        await blockSupport('once stored');
        await load(() => {
          resize('a', { width: 4, height: 12 });
          resize('a', { width: 2, height: 6 });
        });

        await waitFor(async () => expect(await allSizes()).toEqual(all(3, 1, 6)));
      });

      it('gives the bins what another tab stored meanwhile', async () => {
        await blockSupport('once stored', () => {
          const edited = wider({ width: 4, depth: 1, height: 12 });
          void writeDesignParams(id, edited);
        });
        await load(() => resize('a', { height: 12 }));

        await waitFor(async () => expect(await allSizes()).toEqual(all(4, 1, 6)));
      });
    });

    it('takes the way back from a size that it refused before', async () => {
      await store(wider({ width: 2, ...withPattern }));
      useLayoutStore.setState(({ layout }) => ({
        layout: {
          ...layout,
          bins: layout.bins.map((bin, i) => ({ ...bin, x: gridUnits(0), y: gridUnits(i * 10) })),
        },
      }));
      await load(() => {});
      const resized = async (width: number): Promise<void> => {
        await act(async () => resize('a', { width }));
        await act(settleDesignSaves);
      };
      await resized(17);
      expect(await stored()).toEqual([2, 2]);
      await store(wider({ width: 2 }));
      await resized(17);
      expect(await stored()).toEqual([17, 2]);
      await resized(2);

      expect(await stored()).toEqual([2, 2]);
      expect(sizes()).toEqual(everyBin(2, 2));
    });

    it('leaves a refused size to a bin that was unlinked since', async () => {
      await store(wider(withPattern));
      await load(() => {
        resize('b', { width: 17 });
        unlink('b');
      });

      expect(await stored()).toEqual([5, 2]);
      await waitFor(() =>
        expect(sizes()).toEqual([
          [5, 2],
          [17, 2],
        ])
      );
    });

    it('keeps a side past the largest model as the change that it is', async () => {
      const model = await linkModel({ width: 5 });
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({
        layout: {
          ...layout,
          bins: layout.bins.slice(0, 1).map((bin) => ({ ...bin, width: gridUnits(24) })),
        },
      });
      await load(() => resize('a', { width: 25 }));

      expect(expectOk(await loadDesign(model)).envelope).toMatchObject({ width: 24, depth: 2 });
    });

    it('gives the bins the size of the design when it refuses the new one', async () => {
      await store(wider(withPattern));
      await load(() => resize('b', { width: 17 }));

      expect(await stored()).toEqual([5, 2]);
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 2)));
    });

    it('adds no undo step for that, so a redo stays', async () => {
      await store(wider(withPattern));
      await load(() => {
        resize('b', { width: 17 });
        resize('a', { height: 4 });
        useHistoryStore.getState().undo();
      });

      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 2)));
      const { past, future } = useHistoryStore.getState();
      expect([past.length, future.length]).toEqual([1, 1]);
    });

    it('leaves a bin alone that lost its link in the meantime', async () => {
      await store(wider());
      await load(() => {
        resize('a', { depth: 3 });
        const unlink = async (): Promise<boolean> => {
          await new Promise((resolve) => setTimeout(resolve, 30));
          const { layout } = useLayoutStore.getState();
          const bins = layout.bins.map((bin) =>
            bin.id === binId('a') ? { ...bin, linkedDesignId: undefined } : bin
          );
          useLayoutStore.setState({ layout: { ...layout, bins } });
          return true;
        };
        void queueDesignWrite(unlink);
      });

      expect(await stored()).toEqual([5, 3]);
      await waitFor(() =>
        expect(sizes()).toEqual([
          [2, 3],
          [5, 3],
        ])
      );
    });

    it('sees that also when the registry got to know the design later', async () => {
      const { saved } = expectOk(await writeDesignParams(id, wider()));
      removeRegistryEntry(id);
      await load(() => {
        resize('a', { depth: 3 });
        registerDesign(saved);
      });

      expect(await stored()).toEqual([5, 3]);
      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 3)));
    });

    it('changes only that side of an imported model', async () => {
      const model = await linkModel({ width: 5 });
      await load(() => resize('a', { depth: 3 }));

      await waitFor(() => expect(sizes()).toEqual(everyBin(5, 3)));
      expect(expectOk(await loadDesign(model)).envelope).toMatchObject({ width: 5, depth: 3 });
    });

    it('sees a change of an imported model that is smaller than its height step', async () => {
      const model = await linkModel({ height: 6 });
      await load(() => resize('a', { height: 3.4 }));

      expect(expectOk(await loadDesign(model)).structure).toMatchObject({ heightUnits: 3 });
    });
  });

  it('saves a resize once, however often the listeners mount', async () => {
    const leave = await load(() => resize('a', { width: 3 }));
    leave();
    registerDesign(
      expectOk(await writeDesignParams(id, { ...DEFAULT_BIN_PARAMS, ...SIZE, width: 4 })).saved
    );
    await load(() => {});

    expect(await stored()).toEqual([4, 2]);
  });
});
