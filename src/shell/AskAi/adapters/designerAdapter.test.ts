import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { STARTER_IDS } from '@/agent/contract/askFacts';
import { readCutouts } from '@/agent/reader/cutouts';
import type { BinParams } from '@/features/bin-designer/types';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { hostBuilds } from '@/features/bin-designer/utils/buildHost';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { useLayoutStore } from '@/core/store';
import { mm } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { bridgeManager } from '@/shared/generation/bridge';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import type { ImportedMeshStructure, ItemEnvelope } from '@/shared/types/item';
import { resetAllStores } from '@/test/testUtils';
import { CheckUnavailable, designOrItsSave, designShown } from '@/features/ask-ai/adapter';
import { designerAdapter, designerPlace } from './designerAdapter';
import { markWritten } from './appliedBuild';
import { changeChecksOf, checkDesignFindings } from '@/shell/AskAi/adapters/designCheck';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';

type Place = Parameters<typeof designerPlace>[0];
const state = (ui: Partial<Place['ui']>, style: Place['params']['style'] = 'standard'): Place => {
  const live = useDesignerStore.getState();
  return { params: { ...live.params, style }, ui: { ...live.ui, ...ui } };
};

const controller = vi.hoisted(() => ({ started: 0 }));
vi.mock('@/features/bin-designer/utils/designPreview', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startDesignPreview: () => {
    controller.started += 1;
    return true;
  },
}));

const startup = vi.hoisted(() => ({ ended: new Set<() => void>(), over: false }));
vi.mock('@/features/bin-designer/utils/designerStartup', () => ({
  designerStartupOver: () => startup.over,
  onDesignerStartupEnd: (listener: () => void) => {
    startup.ended.add(listener);
    return () => startup.ended.delete(listener);
  },
}));

// resetAllStores leaves the designer store as the test before left it.
const firstParams = useDesignerStore.getState().params;

beforeEach(() => {
  controller.started = 0;
  startup.ended.clear();
  startup.over = false;
  resetAllStores();
  useDesignerStore.setState({ params: firstParams, wasmStatus: 'unloaded' });
});

describe('designerPlace', () => {
  it('names the settings section on screen by its group id', () => {
    for (const group of ['shape', 'top', 'interior', 'base', 'text', 'appearance'] as const) {
      expect(designerPlace(state({ activeCategory: group }))).toBe(`app/designer/${group}`);
    }
    expect(designerPlace(state({ activeCategory: 'selection' }))).toBe('app/designer/selection');
    expect(designerPlace(state({ activeCategory: null }))).toBe('app/designer');
  });

  it('names the settings section below the desktop width, where the editor does not show', () => {
    const open = { cutoutEditorOpen: true, activeCategory: 'top' } as const;
    expect(designerPlace(state({ ...open, cutoutTarget: 'lid' }), false)).toBe('app/designer/top');
  });

  it('names the cutout editor and what it draws on, only where the page shows it', () => {
    const open = { cutoutEditorOpen: true, activeCategory: 'top' } as const;
    expect(designerPlace(state({ ...open, cutoutTarget: 'bin' }, 'solid'))).toBe(
      'app/designer/cutouts'
    );
    expect(designerPlace(state({ ...open, cutoutTarget: 'lid' }))).toBe('app/designer/cutouts/lid');
    expect(designerPlace(state({ ...open, cutoutTarget: 'bin' }, 'standard'))).toBe(
      'app/designer/top'
    );
  });

  it('names the raised board while a closed floor shows it, and the settings once it hides', () => {
    const open = {
      cutoutEditorOpen: true,
      activeCategory: 'interior',
      cutoutTarget: 'raised',
    } as const;
    expect(designerPlace(state(open, 'standard'))).toBe('app/designer/cutouts/raised');
    // A solid body hides the raised board, so the bin's pockets are not on screen either.
    expect(designerPlace(state(open, 'solid'))).toBe('app/designer/interior');
  });
});

describe('designerAdapter', () => {
  it('gives the open design with its params, and none for an item that is not a bin', () => {
    useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Screw bin' });
    expect(designerAdapter.openDesign()).toMatchObject({
      id: 'd1',
      name: 'Screw bin',
      params: useDesignerStore.getState().params,
    });
    expect(designerAdapter.openDesign()?.board).toMatchObject({ shaped: false });
    expect(designerAdapter.openDesign()?.board?.width).toBeGreaterThan(0);
    useDesignerStore.setState({ itemKind: 'toolRack' });
    expect(designerAdapter.openDesign()).not.toHaveProperty('params');
    expect(designerAdapter.openDesign()).not.toHaveProperty('board');
  });

  it('gives an imported bin its stored kind, envelope and structure for the read', async () => {
    const envelope: ItemEnvelope = {
      ...createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors),
      width: 2,
      depth: 3,
    };
    const structure: ImportedMeshStructure = {
      kind: 'importedMesh',
      heightUnits: 6,
      asset: {
        name: 'kobo-tray',
        hash: 'h1',
        triangleCount: 900,
        sizeMm: { x: 83.2, y: 125.1, z: 41.9 },
        bytes: 45_000,
      },
      sourceFileName: 'kobo-tray.stl',
    };
    useDesignerStore.setState({
      currentDesignId: 'kobo',
      designName: 'E-reader tray',
      itemKind: 'importedMesh',
      envelope,
      structure,
    });
    const open = designerAdapter.openDesign();
    expect(open).toEqual({
      id: 'kobo',
      name: 'E-reader tray',
      kind: 'importedMesh',
      envelope,
      structure,
    });
    const { runDesignReaderTool } = await import('@/agent/reader/designs');
    const { ok } = await import('@/core/result');
    const read = await runDesignReaderTool(
      {
        designs: () => Promise.resolve(ok([])),
        design: () => Promise.resolve(ok(null)),
        openDesign: () => open,
        openLayout: () => null,
        openPlan: () => false,
      },
      'read_my_design',
      {}
    );
    expect(read).toMatchObject({
      value: { missing: 'notBin', item: { kind: 'importedMesh', width: 2, depth: 3, height: 6 } },
    });
  });

  it('hints what the designer shows for a bin only', () => {
    const { generation } = useDesignerStore.getState();
    useDesignerStore.setState({
      itemKind: 'bin',
      wasmStatus: 'ready',
      generation: { ...generation, status: 'error', builtEpoch: generation.epoch },
    });
    expect(designerAdapter.onScreen?.()).toBe('failedBuild');
    useDesignerStore.setState({ itemKind: 'toolRack' });
    expect(designerAdapter.onScreen?.()).toBeUndefined();
  });
});

describe("the cutout editor's board", () => {
  // A build that runs, so the design itself hints nothing.
  const strayPocket = () => {
    const { params, generation } = useDesignerStore.getState();
    const stray = {
      ...createDefaultCutout('p1', 'rectangle', 10_000, 10, 20, 20),
      label: 'Pliers',
    };
    useDesignerStore.setState({
      itemKind: 'bin',
      wasmStatus: 'ready',
      generation: { ...generation, status: 'complete', builtEpoch: generation.epoch - 1 },
      params: {
        ...params,
        style: 'solid',
        base: { ...params.base, solid: true },
        cutouts: [stray],
      },
    });
  };

  it('gives its warnings with the open design and hints them, only while it shows', () => {
    strayPocket();
    const ui = useDesignerStore.getState().ui;
    expect(designerAdapter.openDesign()?.pocketScreen).toBeUndefined();
    expect(designerAdapter.onScreen?.()).toBeUndefined();
    useDesignerStore.setState({ ui: { ...ui, cutoutEditorOpen: true, cutoutTarget: 'bin' } });
    expect(designerAdapter.openDesign()?.pocketScreen?.findings).toContainEqual(
      expect.objectContaining({ code: 'pocketOffFloor', names: ['Pliers'] })
    );
    expect(designerAdapter.onScreen?.()).toBe('warnings');
  });

  it('hints a failed build before the warnings of the board', () => {
    strayPocket();
    const { ui, generation } = useDesignerStore.getState();
    useDesignerStore.setState({
      ui: { ...ui, cutoutEditorOpen: true, cutoutTarget: 'bin' },
      generation: { ...generation, status: 'error', builtEpoch: generation.epoch },
    });
    expect(designerAdapter.onScreen?.()).toBe('failedBuild');
  });
});

describe('the board of the open design', () => {
  it('reads a solid body from base.solid, as the generator does, not from the style', () => {
    const params = useDesignerStore.getState().params;
    useDesignerStore.setState({
      itemKind: 'bin',
      params: { ...params, style: 'solid', base: { ...params.base, solid: false } },
    });
    expect(designerAdapter.openDesign()?.board).toMatchObject({ solid: false });
    useDesignerStore.setState({ params: { ...params, base: { ...params.base, solid: true } } });
    expect(designerAdapter.openDesign()?.board).toMatchObject({ solid: true });
  });
});

describe('a pocket that is selected on the 3D model', () => {
  it('is told apart from its twin in the read of the pockets', () => {
    const { params, ui, designSession } = useDesignerStore.getState();
    const twin = (id: string, x: number) => createDefaultCutout(id, 'circle', x, 5, 8, 8);
    useDesignerStore.setState({
      itemKind: 'bin',
      params: {
        ...params,
        style: 'solid',
        base: { ...params.base, solid: true },
        cutouts: [twin('left', 5), twin('right', 20)],
      },
      ui: { ...ui, selectedPartKey: 'cutout:right' },
    });
    expect(readCutouts(designerAdapter.openDesign()).selected).toEqual(['right']);
    // The question was asked at the other one, before the reader selected this one.
    const askedAt = { session: designSession, key: 'cutout:left' };
    const asked = designerAdapter.openDesign(askedAt);
    expect(readCutouts(asked).selected).toEqual(['left']);
    expect(asked?.screen?.selected?.pockets).toEqual(['left']);
    // Another design that is not saved either, with a pocket of the same id.
    useDesignerStore.setState({ designSession: designSession + 1 });
    expect(designerAdapter.openDesign(askedAt)?.screen).not.toHaveProperty('selected');
    useDesignerStore.setState({ ui });
    expect(readCutouts(designerAdapter.openDesign())).not.toHaveProperty('selected');
  });
});

describe('the designer check', () => {
  it('has nothing to check for an item that is not a bin', async () => {
    useDesignerStore.setState({ itemKind: 'toolRack' });
    await expect(designerAdapter.check?.()).rejects.toBeInstanceOf(CheckUnavailable);
  });

  it("adds the cutout editor's pocket checks for a solid bin's floor", async () => {
    useDesignerStore.setState({ itemKind: 'bin' });
    const params = useDesignerStore.getState().params;
    const square = (id: string, x: number) => ({
      id,
      shape: 'rectangle' as const,
      x,
      y: 10,
      width: 20,
      depth: 20,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    });
    useDesignerStore.getState().setParams({
      style: 'solid',
      base: { ...params.base, solid: true },
      cutouts: [square('a', 10), square('b', 30.5)],
    });
    const findings = await designerAdapter.check?.();
    expect(findings).toContainEqual(expect.objectContaining({ code: 'pocketThinWall' }));
  });

  it('checks no pocket past the copies that the MCP server checks, as it does', async () => {
    useDesignerStore.setState({ itemKind: 'bin' });
    const params = useDesignerStore.getState().params;
    const cutouts = Array.from({ length: 401 }, (_, i) => ({
      id: `p${i}`,
      shape: 'rectangle' as const,
      x: 5 + (i % 20) * 2,
      y: 5 + Math.floor(i / 20) * 2,
      width: 1,
      depth: 1,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    }));
    useDesignerStore.getState().setParams({
      width: 2,
      depth: 2,
      style: 'solid',
      base: { ...params.base, solid: true },
      cutouts,
    });
    const findings = await designerAdapter.check?.();
    expect(findings?.filter((f) => f.code.startsWith('pocket'))).toEqual([
      { code: 'pocketsTooMany', severity: 'warning' },
    ]);
  });
});

describe('the designer starters that fit', () => {
  it('offers only what the bin lacks and its style can take', () => {
    const { situation } = designerAdapter;
    const first = useDesignerStore.getState().params;
    const plain = DEFAULT_BIN_PARAMS;
    const offered = (params: BinParams): string[] => {
      useDesignerStore.setState({ params });
      return STARTER_IDS.filter((id) => situation?.fits?.(id) !== false);
    };
    const own = ['scoop', 'compartments', 'labelTab', 'toolSet'];
    const ofBin = (params: BinParams): string[] => offered(params).filter((id) => own.includes(id));
    expect(ofBin(plain)).toEqual(['scoop', 'compartments', 'labelTab']);
    expect(ofBin({ ...plain, scoop: { ...plain.scoop, enabled: true } })).not.toContain('scoop');
    expect(ofBin({ ...plain, label: { ...plain.label, enabled: true } })).not.toContain('labelTab');
    expect(
      ofBin({ ...plain, compartments: { ...plain.compartments, cols: 2, cells: [0, 1] } })
    ).not.toContain('compartments');
    const solid = { ...plain, style: 'solid' as const, base: { ...plain.base, solid: true } };
    expect(ofBin(solid)).toContain('toolSet');
    expect(ofBin(solid)).not.toContain('scoop');
    const pocket = {
      id: 'a',
      shape: 'slot' as const,
      x: 10,
      y: 10,
      width: 20,
      depth: 20,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
    expect(offered({ ...solid, cutouts: [pocket] })).toContain('fingerAccess');
    expect(offered({ ...solid, cutouts: [pocket] })).not.toContain('spacePockets');
    const three = ['a', 'b', 'c'].map((id) => ({ ...pocket, id }));
    expect(offered({ ...solid, cutouts: three })).toContain('spacePockets');
    const cut = { ...pocket, id: 'f', finger: { bottom: 'curved' as const } };
    expect(offered({ ...solid, cutouts: [pocket, cut] })).not.toContain('fingerAccess');
    useDesignerStore.setState({ params: first });
  });

  it('offers no change that the panel locks for this bin', () => {
    const { situation } = designerAdapter;
    const first = useDesignerStore.getState().params;
    const offered = (over: Partial<BinParams>): string[] => {
      useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, ...over } });
      return (['scoop', 'compartments', 'labelTab'] as const).filter((id) => situation?.fits?.(id));
    };
    expect(offered({})).toEqual(['scoop', 'compartments', 'labelTab']);
    expect(offered({ height: 1 })).not.toContain('labelTab');
    const cellMask = { cols: 4, rows: 4, cells: [...Array<0 | 1>(15).fill(1), 0 as const] };
    expect(offered({ width: 2, depth: 2, cellMask })).toEqual([]);
    useDesignerStore.setState({ params: first });
  });

  it('gives new work to check after the print bed changes', () => {
    const { situation } = designerAdapter;
    const heard = vi.fn();
    const stop = situation?.subscribe(heard);
    const before = situation?.subject?.();
    expect(situation?.subject?.()).toBe(before);
    useLayoutStore.setState(({ layout }) => ({ layout: { ...layout, printBedSize: mm(120) } }));
    expect(heard).toHaveBeenCalled();
    expect(situation?.subject?.()).not.toBe(before);
    stop?.();
  });
});

describe('the designer situation', () => {
  it('gives new work after half bins go on or off, which change the sizes a pack may use', () => {
    const { situation } = designerAdapter;
    const { ui } = useDesignerStore.getState();
    const before = situation?.subject?.();
    useDesignerStore.setState({ ui: { ...ui, halfGridMode: !ui.halfGridMode } });
    expect(situation?.subject?.()).not.toBe(before);
    useDesignerStore.setState({ ui });
  });

  it('names a bin with pockets, a build that failed, and an item with no checks', () => {
    const { situation } = designerAdapter;
    // The shared reset leaves the designer store as the test before left it.
    const first = useDesignerStore.getState();
    const { params, generation } = first;
    useDesignerStore.setState({
      itemKind: 'bin',
      wasmStatus: 'unloaded',
      generation: { ...generation, status: 'idle' },
      params: { ...params, base: { ...params.base, solid: false }, cutouts: [] },
    });
    const heard = vi.fn();
    const stop = situation?.subscribe(heard);
    expect(situation?.get()).toBe('default');
    const pocket = {
      id: 'a',
      shape: 'rectangle' as const,
      x: 10,
      y: 10,
      width: 20,
      depth: 20,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
    // The generator cuts pockets only into a solid body.
    useDesignerStore.setState({
      params: { ...params, base: { ...params.base, solid: false }, cutouts: [pocket] },
    });
    expect(heard).toHaveBeenCalled();
    expect(situation?.get()).toBe('default');
    useDesignerStore.getState().setParams({
      style: 'solid',
      base: { ...params.base, solid: true },
      cutouts: [pocket],
    });
    expect(situation?.get()).toBe('pockets');
    useDesignerStore.setState({
      wasmStatus: 'error',
      generation: { ...generation, status: 'error' },
    });
    expect(situation?.get()).toBe('pockets');
    useDesignerStore.setState({ wasmStatus: 'ready' });
    expect(situation?.get()).toBe('failed');
    useDesignerStore.setState({ itemKind: 'toolRack' });
    expect(situation?.get()).toBe('other');
    stop?.();
    useDesignerStore.setState({
      itemKind: first.itemKind,
      wasmStatus: first.wasmStatus,
      generation: first.generation,
      params: first.params,
    });
  });
});

describe('checkDesignFindings', () => {
  it('finds nothing in the default bin, and a split for a bin past the print bed', async () => {
    const params = useDesignerStore.getState().params;
    expect(await checkDesignFindings(params)).toEqual([]);
    expect(await checkDesignFindings({ ...params, width: 16, depth: 16 })).toContainEqual(
      expect.objectContaining({ code: 'needsSplit', severity: 'warning' })
    );
  });

  it('checks the bed of the open layout, and a part that prints whole past it', async () => {
    const params = useDesignerStore.getState().params;
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, printBedSize: mm(180), printBedDepth: mm(180) },
    }));
    expect(await checkDesignFindings({ ...params, width: 5, depth: 5 })).toContainEqual(
      expect.objectContaining({ code: 'needsSplit', mm: 180 })
    );
    expect(
      await checkDesignFindings({ ...params, width: 8, depth: 8, splitToFitBed: false })
    ).toContainEqual(expect.objectContaining({ code: 'partOverBed', severity: 'problem' }));
  });

  it('does not mark an odd width that the design had as added', async () => {
    const before = { ...useDesignerStore.getState().params, width: 6.6 };
    expect(await changeChecksOf({ ...before, height: 8 }, before)).toMatchObject({
      findings: expect.arrayContaining([
        expect.objectContaining({ key: 'width', value: 6.6, nearestStep: 6.5, added: false }),
      ]),
    });
  });

  it('names the setting that is out of range', async () => {
    const params = useDesignerStore.getState().params;
    expect(await checkDesignFindings({ ...params, width: 60 })).toContainEqual(
      expect.objectContaining({ code: 'sizeOutOfRange', key: 'width' })
    );
  });
});

describe('the design preview', () => {
  const change = {
    id: 'd',
    kind: 'change' as const,
    title: 'Taller',
    preview: null,
    data: {
      tool: 'design',
      input: {
        summary: 'Taller',
        target: 'new',
        name: 'Tall',
        set: [{ path: 'height', value: 9 }],
      },
      target: 'new',
      designId: null,
      name: 'Tall',
      changes: [],
      plan: null,
    },
    unavailable: false,
  };

  it('starts once the change code loads', async () => {
    designerAdapter.preview?.(change);
    await vi.waitFor(() => expect(controller.started).toBe(1));
  });

  it('does not start when the card ends before the change code loads', async () => {
    designerAdapter.preview?.(change);
    designerAdapter.clearPreview?.();
    await designerAdapter.prepareChange?.({ id: 'x', name: 'other', input: {} });
    expect(controller.started).toBe(0);
  });
});

describe('the build after an Apply', () => {
  const call = (id: string) => ({
    id,
    kind: 'change' as const,
    title: 'Taller',
    preview: null,
    data: null,
    unavailable: false,
  });
  const live = new AbortController().signal;

  it('waits for the build of a call that the designer applied, and for nothing else', async () => {
    markWritten('applied');
    // No designer builds in this test, so the wait ends at once without a result.
    await expect(designerAdapter.appliedBuild?.(call('applied'), live)).resolves.toMatchObject({
      state: 'unknown',
    });
    await expect(designerAdapter.appliedBuild?.(call('never'), live)).resolves.toBeUndefined();
  });

  const pocket = {
    id: 'p1',
    shape: 'rectangle' as const,
    x: 2,
    y: 2,
    width: 20,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
  };

  it.each([
    ['design', 'propose_design_changes', { target: 'open', set: [{ path: 'width', value: 3 }] }],
    ['pocket', 'propose_cutout_changes', { set: [{ path: 'p1.x', value: 4 }] }],
  ])(
    'gives the chat the build of a %s Apply that went through the adapter',
    async (_kind, name, change) => {
      const { params } = useDesignerStore.getState();
      useDesignerStore.setState({ currentDesignId: 'd1', itemKind: 'bin' });
      useDesignerStore
        .getState()
        .setParams({ style: 'solid', base: { ...params.base, solid: true }, cutouts: [pocket] });
      const card = await designerAdapter.prepareChange?.({
        id: `through-${name}`,
        name,
        input: { summary: 'Wider', ...change },
      });
      if (card === undefined || card === null) throw new Error('not prepared');
      await expect(
        designerAdapter.applyChange?.(card, createCqrsMutations(commandBus))
      ).resolves.toMatchObject({ outcome: 'applied' });
      const unhost = hostBuilds();
      try {
        const { generation } = useDesignerStore.getState();
        useDesignerStore.setState({
          generation: { ...generation, status: 'complete', builtEpoch: generation.epoch },
        });
        await expect(designerAdapter.appliedBuild?.(card, live)).resolves.toMatchObject({
          state: 'built',
        });
      } finally {
        unhost();
      }
    }
  );
});

describe('the wait for the designer to hold its design', () => {
  it('ends at once when a design is open', async () => {
    useDesignerStore.setState({ currentDesignId: 'd1' });
    await expect(designerAdapter.settled?.()).resolves.toBeUndefined();
  });

  it('ends when the design that the designer loads at its start opens', async () => {
    useDesignerStore.setState({ currentDesignId: null });
    let settled = false;
    const wait = designerAdapter.settled?.().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    useDesignerStore.setState({ designName: 'Still loading' });
    await Promise.resolve();
    expect(settled).toBe(false);
    useDesignerStore.setState({ currentDesignId: 'd1' });
    await wait;
    expect(settled).toBe(true);
    expect(startup.ended.size).toBe(0);
  });

  it('ends when the startup load ends with no design, and waits for a load that is slow', async () => {
    vi.useFakeTimers();
    try {
      useDesignerStore.setState({ currentDesignId: null });
      let settled = false;
      const wait = designerAdapter.settled?.().then(() => {
        settled = true;
      });
      // A slow load still ends a preview when it lands, so the wait does not give up on it.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(settled).toBe(false);
      for (const end of startup.ended) end();
      await wait;
      expect(settled).toBe(true);
      expect(startup.ended.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends at once when the startup load ended with no design before the wait started', async () => {
    vi.useFakeTimers();
    try {
      useDesignerStore.setState({ currentDesignId: null });
      startup.over = true;
      let settled = false;
      void designerAdapter.settled?.().then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(true);
      expect(startup.ended.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends by itself for a designer that never starts', async () => {
    vi.useFakeTimers();
    try {
      useDesignerStore.setState({ currentDesignId: null });
      let settled = false;
      const wait = designerAdapter.settled?.().then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(19_900);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      await wait;
      expect(settled).toBe(true);
      expect(startup.ended.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the design on screen', () => {
  it('is a saved design in any session, and an unsaved one only in its own', () => {
    const session = useDesignerStore.getState().designSession;
    useDesignerStore.setState({ currentDesignId: 'd1', designSession: session + 1 });
    expect(designShown({ designId: 'd1', session })).toBe(true);
    expect(designShown({ designId: 'd2', session: session + 1 })).toBe(false);
    useDesignerStore.setState({ currentDesignId: null });
    expect(designShown({ designId: null, session: session + 1 })).toBe(true);
    expect(designShown({ designId: null, session })).toBe(false);
  });

  it('is still the unsaved design after its first save, until another design opens', () => {
    const { designSession: session } = useDesignerStore.getState();
    useDesignerStore.setState({ currentDesignId: 'd1' });
    expect(designShown({ designId: null, session })).toBe(false);
    expect(designOrItsSave({ designId: null, session })).toBe(true);
    expect(designOrItsSave({ designId: 'd2', session })).toBe(false);
    useDesignerStore.setState({ currentDesignId: 'd2', designSession: session + 1 });
    expect(designOrItsSave({ designId: null, session })).toBe(false);
  });
});

describe('the export window', () => {
  it('prepares open_export in the designer, shows no preview, and opens the window at its button', async () => {
    useDesignerStore.setState({ currentDesignId: 'd1', itemKind: 'bin', designName: 'Screw bin' });
    useDesignerStore.getState().setExportDialogOpen(false);
    const card = await designerAdapter.prepareChange?.({
      id: 'toolu_export',
      name: 'open_export',
      input: { kind: 'design', format: '3mf' },
    });
    if (card === undefined || card === null) throw new Error('not prepared');
    expect(card.data).toMatchObject({ tool: 'export', designId: 'd1' });

    designerAdapter.preview?.(card);
    await designerAdapter.prepareChange?.({ id: 'x', name: 'other', input: {} });
    expect(controller.started).toBe(0);

    await expect(
      designerAdapter.applyChange?.(card, createCqrsMutations(commandBus))
    ).resolves.toMatchObject({ outcome: 'opened', format: '3mf' });
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(true);
    expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('3mf');
  });

  const exportCall = { id: 'toolu_export', name: 'open_export', input: { kind: 'design' } };
  const preparedExport = async (): Promise<
    NonNullable<Awaited<ReturnType<NonNullable<typeof designerAdapter.prepareChange>>>>
  > => {
    useDesignerStore.setState({ currentDesignId: 'd1', itemKind: 'bin', designName: 'Screw bin' });
    useDesignerStore.getState().setExportDialogOpen(false);
    const card = await designerAdapter.prepareChange?.(exportCall);
    if (card === undefined || card === null) throw new Error('not prepared');
    return card;
  };

  it('opens nothing while the designer shows a preview, at the card or at its button', async () => {
    const card = await preparedExport();
    const params = useDesignerStore.getState().params;
    useDesignPreviewStore.setState({
      session: {
        id: 1,
        phase: 'open',
        proposal: params,
        error: null,
        params,
        generation: { status: 'idle', mesh: null, isDraft: false },
        splitPieceMeshes: [],
      },
    });
    const refused = { outcome: 'refused', reason: expect.stringContaining('preview') };
    await expect(designerAdapter.prepareChange?.(exportCall)).resolves.toMatchObject({
      data: null,
      settled: refused,
    });
    await expect(
      designerAdapter.applyChange?.(card, createCqrsMutations(commandBus))
    ).resolves.toEqual(refused);
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
    useDesignPreviewStore.setState({ session: null });
  });

  it.each([
    ['ready', 'stopped', 'reload the page'],
    ['error', 'failed to load', 'reload the page'],
    ['unsupported', 'cannot run', 'a reload does not help, and that another browser does'],
  ] as const)(
    'opens nothing with the engine status %s and no engine, at the card or at its button',
    async (wasmStatus, problem, advice) => {
      const card = await preparedExport();
      useDesignerStore.setState({ wasmStatus });
      const refused = {
        outcome: 'refused',
        reason: expect.stringMatching(new RegExp(`${problem}.*${advice}`)),
      };
      for (const kind of ['design', 'labelPlates']) {
        await expect(
          designerAdapter.prepareChange?.({ ...exportCall, input: { kind } })
        ).resolves.toMatchObject({ data: null, settled: refused });
      }
      await expect(
        designerAdapter.applyChange?.(card, createCqrsMutations(commandBus))
      ).resolves.toEqual(refused);
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
    }
  );

  it('names the baseplate page for a baseplate export while the engine is stopped', async () => {
    await preparedExport();
    useDesignerStore.setState({ wasmStatus: 'ready' });
    await expect(
      designerAdapter.prepareChange?.({ ...exportCall, input: { kind: 'baseplate' } })
    ).resolves.toMatchObject({
      settled: { reason: expect.stringContaining('baseplate page is not on screen') },
    });
  });

  it.each([
    ['loading', false],
    ['ready', true],
  ] as const)(
    'opens the window while the engine status is %s and its readiness is %s',
    async (wasmStatus, ready) => {
      const engine = vi.spyOn(bridgeManager, 'engineReady', 'get').mockReturnValue(ready);
      onTestFinished(() => engine.mockRestore());
      useDesignerStore.setState({ wasmStatus });
      const card = await preparedExport();
      expect(card.settled).toBeUndefined();
      await expect(
        designerAdapter.applyChange?.(card, createCqrsMutations(commandBus))
      ).resolves.toMatchObject({ outcome: 'opened' });
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(true);
    }
  );

  it('opens nothing after a Stop', async () => {
    const card = await preparedExport();
    const stop = new AbortController();
    stop.abort();
    await expect(
      designerAdapter.applyChange?.(card, createCqrsMutations(commandBus), stop.signal)
    ).rejects.toThrow();
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
  });

  it("takes the window's own split when the chat leaves it out, with the maker's tick first", async () => {
    useDesignerStore.getState().setParams({ width: 8, depth: 8 });
    const planned = async (): Promise<unknown> => (await preparedExport()).data;
    await expect(planned()).resolves.toMatchObject({ export: { split: true } });
    useDesignerStore.getState().chooseExportSplit(false);
    await expect(planned()).resolves.toMatchObject({ export: { split: false } });
  });

  it('opens for a design that the first save gave its id, and not after another opened', async () => {
    useDesignerStore.setState({ currentDesignId: null, itemKind: 'bin', designName: 'New bin' });
    useDesignerStore.getState().setExportDialogOpen(false);
    const card = await designerAdapter.prepareChange?.(exportCall);
    if (card === undefined || card === null) throw new Error('not prepared');
    useDesignerStore.setState({ currentDesignId: 'd9' });
    const mutations = createCqrsMutations(commandBus);
    await expect(designerAdapter.applyChange?.(card, mutations)).resolves.toMatchObject({
      outcome: 'opened',
    });
    useDesignerStore.getState().setExportDialogOpen(false);
    useDesignerStore.setState((state) => ({ designSession: state.designSession + 1 }));
    await expect(designerAdapter.applyChange?.(card, mutations)).resolves.toMatchObject({
      outcome: 'refused',
    });
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
  });
});
