import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { designId, gridUnits, layoutId, mm } from '@/core/types';
import type { Bin } from '@/core/types';
import { registerDesign } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { LocalMutationsProvider } from '@/shared/contexts';
import type { BinParams } from '@/shared/types/bin';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useKnifeRestPairing } from './useKnifeRestPairing';

const BLOCK_ID = designId('knives');

const KNIFE_BLOCK: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 6,
  depth: 1,
  height: 8,
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
  cutouts: [
    {
      id: 'chef',
      shape: 'knifeSlot',
      x: 20,
      y: 16,
      width: 215,
      depth: 3.8,
      cutDepth: 51,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      knife: {
        bladeLengthMm: 205,
        heelHeightMm: 47,
        spineThicknessMm: 2.3,
        handleWidthMm: 23,
        handleHeightMm: 23,
        openEnd: 'end',
      },
    },
  ],
  knifeRest: { enabled: true, gapMm: 84 },
};

const saveBlock = (params: BinParams): void => {
  registerDesign({
    id: BLOCK_ID,
    name: 'Knife block',
    updatedAt: '2026-01-01T00:00:00.000Z',
    params,
  });
};

const bins = (): Bin[] => useLayoutStore.getState().layout.bins;

const mountPairing = () =>
  renderHook(() => useKnifeRestPairing(), { wrapper: LocalMutationsProvider });

let opened = 0;

/** Each layout gets its own id, as the hook remembers its work for the session. */
const openLayout = (layoutBins: Bin[]): void => {
  opened += 1;
  useLayoutStore.setState({
    layout: createTestLayout({ bins: layoutBins }),
    activeLayoutId: layoutId(`layout-${opened}`),
  });
};

describe('useKnifeRestPairing', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAllStores();
    saveBlock(KNIFE_BLOCK);
    openLayout([
      createTestBin({ width: gridUnits(6), depth: gridUnits(1), linkedDesignId: BLOCK_ID }),
    ]);
  });

  it('puts the rest beside its block, as one step that undo takes back', () => {
    mountPairing();

    const [block, rest] = bins();
    expect(rest).toMatchObject({ x: 8, y: 0, width: 1, depth: 1, height: 6, pairRole: 'rest' });
    expect(block).toMatchObject({ pairId: rest.pairId, pairRole: 'block' });

    act(() => useHistoryStore.getState().undo());
    expect(bins()).toHaveLength(1);
    expect(bins()[0].pairId).toBeUndefined();
  });

  it('leaves the gap behind a block in rows, which can be smaller than columns', () => {
    const [chef] = KNIFE_BLOCK.cutouts;
    saveBlock({
      ...KNIFE_BLOCK,
      width: 1,
      depth: 6,
      cutouts: [{ ...chef, x: -88, y: 125.6, rotation: 270 }],
    });
    openLayout([
      createTestBin({ width: gridUnits(1), depth: gridUnits(6), linkedDesignId: BLOCK_ID }),
    ]);
    useLayoutStore.setState(({ layout }) => ({
      layout: {
        ...layout,
        drawer: { ...layout.drawer, depth: gridUnits(12) },
        gridUnitMm: mm(42),
        gridUnitMmY: mm(21),
      },
    }));
    mountPairing();

    expect(bins()[1]).toMatchObject({ pairRole: 'rest', x: 0, y: 10 });
  });

  it('takes the rest away when the design loses it, and unpairs the block', () => {
    mountPairing();
    expect(bins()).toHaveLength(2);

    act(() => saveBlock({ ...KNIFE_BLOCK, knifeRest: undefined }));

    expect(bins()).toHaveLength(1);
    expect(bins()[0].pairId).toBeUndefined();
    expect(bins()[0].pairRole).toBeUndefined();
  });

  it('leaves a removed rest in place once the user undoes the removal', () => {
    mountPairing();
    const withoutRest = { ...KNIFE_BLOCK, knifeRest: undefined };
    act(() => saveBlock(withoutRest));

    act(() => useHistoryStore.getState().undo());
    expect(bins().map((bin) => bin.pairRole)).toEqual(['block', 'rest']);
    expect(useHistoryStore.getState().canRedo).toBe(true);

    act(() => useHistoryStore.getState().redo());
    expect(bins()).toHaveLength(1);

    act(() => useHistoryStore.getState().undo());
    act(() => useHistoryStore.getState().undo());
    expect(bins()).toHaveLength(1);
    expect(useHistoryStore.getState().canUndo).toBe(false);
  });

  it('removes the rest again when the design gets it back and then loses it', () => {
    mountPairing();
    const withoutRest = { ...KNIFE_BLOCK, knifeRest: undefined };
    act(() => saveBlock(withoutRest));
    act(() => useHistoryStore.getState().undo());

    act(() => saveBlock(KNIFE_BLOCK));
    expect(bins()).toHaveLength(2);
    act(() => saveBlock(withoutRest));
    expect(bins()).toHaveLength(1);
  });

  it('keeps to what the user undid after a visit to another page', () => {
    const creation = mountPairing();
    act(() => useHistoryStore.getState().undo());
    expect(bins()).toHaveLength(1);
    creation.unmount();

    const again = mountPairing();
    expect(bins()).toHaveLength(1);
    expect(useHistoryStore.getState().canRedo).toBe(true);

    act(() => useHistoryStore.getState().redo());
    act(() => saveBlock({ ...KNIFE_BLOCK, knifeRest: undefined }));
    act(() => useHistoryStore.getState().undo());
    expect(bins()).toHaveLength(2);
    again.unmount();

    mountPairing();
    expect(bins()).toHaveLength(2);
    expect(useHistoryStore.getState().canRedo).toBe(true);
  });

  it('puts a rest back when the design loses it and gets it back, between visits', () => {
    mountPairing().unmount();
    expect(bins()).toHaveLength(2);

    act(() => saveBlock({ ...KNIFE_BLOCK, knifeRest: undefined }));
    mountPairing().unmount();
    expect(bins()).toHaveLength(1);

    act(() => saveBlock(KNIFE_BLOCK));
    mountPairing();
    expect(bins().map((bin) => bin.pairRole)).toEqual(['block', 'rest']);
  });

  it('takes a rest that goes and comes back in one visit to the designer as new', () => {
    const creation = mountPairing();
    act(() => useHistoryStore.getState().undo());
    creation.unmount();
    act(() => saveBlock({ ...KNIFE_BLOCK, knifeRest: undefined }));
    act(() => saveBlock(KNIFE_BLOCK));

    mountPairing();
    expect(bins()).toHaveLength(2);
  });

  it('takes a rest that comes and goes in one visit to the designer as new', () => {
    const withoutRest = { ...KNIFE_BLOCK, knifeRest: undefined };
    const removal = mountPairing();
    act(() => saveBlock(withoutRest));
    act(() => useHistoryStore.getState().undo());
    expect(bins()).toHaveLength(2);
    removal.unmount();
    act(() => saveBlock(KNIFE_BLOCK));
    act(() => saveBlock(withoutRest));

    mountPairing();
    expect(bins()).toHaveLength(1);
  });

  it('puts a rest back when another tab takes it away and brings it back', () => {
    const REGISTRY = 'gridfinity-custom-bins-v1';
    const withRest = localStorage.getItem(REGISTRY) ?? '';
    saveBlock({ ...KNIFE_BLOCK, knifeRest: undefined });
    const withoutRest = localStorage.getItem(REGISTRY) ?? '';
    saveBlock(KNIFE_BLOCK);
    const saveInOtherTab = (registry: string): void => {
      localStorage.setItem(REGISTRY, registry);
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: REGISTRY }));
      });
    };

    mountPairing();
    expect(bins()).toHaveLength(2);
    saveInOtherTab(withoutRest);
    expect(bins()).toHaveLength(1);
    saveInOtherTab(withRest);
    expect(bins()).toHaveLength(2);
  });

  it('cleans up each copy of a layout, whose bins keep their ids', () => {
    mountPairing();
    const paired = structuredClone(bins());
    expect(paired).toHaveLength(2);

    act(() => saveBlock({ ...KNIFE_BLOCK, knifeRest: undefined }));
    expect(bins()).toHaveLength(1);

    act(() => openLayout(paired));
    expect(bins()).toHaveLength(1);
  });
});
