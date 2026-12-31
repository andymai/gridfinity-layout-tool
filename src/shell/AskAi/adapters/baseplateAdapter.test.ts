import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useShallow } from 'zustand/shallow';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { DrawerOutline, StoredBaseplateParams } from '@/core/types';
import { applyBaseplateCall, prepareBaseplateCall } from '@/features/ask-ai/utils/baseplateCalls';
import { selectGenerationTriggers } from '@/features/baseplate/hooks/generationTriggers';
import { useEndPreviewOnRestore } from '@/features/baseplate/hooks/useEndPreviewOnRestore';
import { useShownPlateParams } from '@/features/baseplate/hooks/useShownPlateParams';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import type { BaseplateTiling } from '@/features/baseplate/types/tiling';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { CheckUnavailable } from '@/features/ask-ai/adapter';
import type { BaseplatePlate } from '@/features/ask-ai/adapter';
import { baseplateAdapter, checkBaseplate, checkBaseplateMembers } from './baseplateAdapter';

const L_SHAPE: DrawerOutline = {
  vertices: [
    { x: 0, y: 0 },
    { x: 168, y: 0 },
    { x: 168, y: 63 },
    { x: 84, y: 63 },
    { x: 84, y: 126 },
    { x: 0, y: 126 },
  ],
  authoring: { kind: 'pen' },
};

// The tip past the grid on the right gives the grid room to slide sideways.
const ARROW: DrawerOutline = {
  vertices: [
    { x: 0, y: 0 },
    { x: 168, y: 0 },
    { x: 252, y: 63 },
    { x: 168, y: 126 },
    { x: 0, y: 126 },
  ],
  authoring: { kind: 'pen' },
};

const plate = (params: StoredBaseplateParams, x = 0, lowProfileBase = false): BaseplatePlate => ({
  params,
  gridShift: { x, y: 0 },
  lowProfileBase,
});

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState({
    tiling: null,
    previewParams: null,
    previewGridShift: null,
    selectedPieceLabel: null,
    selectedZone: null,
    wasmStatus: 'unloaded',
    generation: { status: 'idle', mesh: null, epoch: 0 },
  });
  useLayoutStore.setState({
    layout: createTestLayout({
      drawer: {
        width: gridUnits(4),
        depth: gridUnits(3),
        height: heightUnits(12),
        measuredMm: { width: 160, depth: 126 },
      },
      baseplateParams: DEFAULT_BASEPLATE_PARAMS,
    }),
    activeLayoutId: layoutId('desk'),
  });
});

describe('whether the plate has a shape', () => {
  it('is true for a synced drawer shape and for a large corner radius only', () => {
    const { layout } = useLayoutStore.getState();
    const shaped = (params: Partial<StoredBaseplateParams>, outline?: DrawerOutline) =>
      baseplateAdapter.plateShaped?.({
        ...layout,
        drawer: { ...layout.drawer, outline },
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...params },
      });
    expect(shaped({})).toBe(false);
    expect(shaped({}, L_SHAPE)).toBe(true);
    expect(shaped({ syncWithLayout: false }, L_SHAPE)).toBe(false);
    expect(shaped({ cornerRadius: mm(4) })).toBe(false);
    expect(shaped({ cornerRadius: mm(50) })).toBe(true);
  });
});

describe('the baseplate situation', () => {
  it('names a plate in pieces, a build that failed, and a layout that has no checks', () => {
    const { situation } = baseplateAdapter;
    const heard = vi.fn();
    const stop = situation?.subscribe(heard);
    expect(situation?.get()).toBe('default');
    useBaseplatePageStore.setState({ tiling: { isSplit: true } as BaseplateTiling });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(situation?.get()).toBe('split');
    const { generation } = useBaseplatePageStore.getState();
    useBaseplatePageStore.setState({
      wasmStatus: 'unsupported',
      generation: { ...generation, status: 'error' },
    });
    expect(situation?.get()).toBe('split');
    useBaseplatePageStore.setState({ wasmStatus: 'ready' });
    expect(situation?.get()).toBe('failed');
    useLayoutStore.setState({ activeLayoutId: null });
    expect(heard).toHaveBeenCalledTimes(4);
    expect(situation?.get()).toBe('other');
    stop?.();
    heard.mockClear();
    useBaseplatePageStore.setState({ tiling: null });
    useLayoutStore.setState({ activeLayoutId: layoutId('desk') });
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('the baseplate starters that fit', () => {
  it('offers only what the plate lacks', () => {
    const { situation } = baseplateAdapter;
    const ids = ['magnets', 'joinPieces', 'eco'] as const;
    const offered = (): string[] => ids.filter((id) => situation?.fits?.(id));
    expect(offered()).toEqual(['magnets', 'joinPieces', 'eco']);
    useLayoutStore.getState().setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      magnetHoles: true,
      connectorNubs: true,
      ecoPlate: true,
    });
    expect(offered()).toEqual([]);
  });

  it('offers magnets and an eco plate for a STEP file, which never stacks', () => {
    const { situation } = baseplateAdapter;
    const first = useBaseplatePageStore.getState().exportFileNameConfig;
    useLayoutStore.getState().setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      stackPrint: { enabled: true, gapMm: mm(0.2) },
    });
    const offered = (): string[] =>
      (['magnets', 'eco'] as const).filter((id) => situation?.fits?.(id));
    expect(offered()).toEqual([]);
    useBaseplatePageStore.setState({ exportFileNameConfig: { ...first, format: 'step' } });
    expect(offered()).toEqual(['magnets', 'eco']);
    useBaseplatePageStore.setState({ exportFileNameConfig: first });
  });

  it('gives new work to check after a print setting or the file format changes', () => {
    const { situation } = baseplateAdapter;
    const first = useBaseplatePageStore.getState().exportFileNameConfig;
    const heard = vi.fn();
    const stop = situation?.subscribe(heard);
    const before = situation?.subject?.();
    expect(situation?.subject?.()).toBe(before);
    useSettingsStore.setState(({ settings }) => ({
      settings: {
        ...settings,
        printSettings: { ...settings.printSettings, nozzleSizeMm: 0.8 },
      },
    }));
    expect(heard).toHaveBeenCalled();
    const nozzle = situation?.subject?.();
    expect(nozzle).not.toBe(before);
    useBaseplatePageStore.setState({ exportFileNameConfig: { ...first, format: 'step' } });
    expect(situation?.subject?.()).not.toBe(nozzle);
    useBaseplatePageStore.setState({ exportFileNameConfig: first });
    stop?.();
  });
});

describe('the baseplate adapter', () => {
  it('finds pieces past the print bed and a plate past the measured drawer', () => {
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        printBedSize: mm(100),
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          splitOverride: { cols: [gridUnits(4)], rows: [gridUnits(3)] },
        },
      },
    }));
    const findings = checkBaseplate();
    expect(findings[0]).toMatchObject({ code: 'pieceOverBed', severity: 'problem', count: 1 });
    expect(findings[1]).toEqual({ code: 'plateOverDrawer', severity: 'problem', mm: 8 });
  });

  it('checks proposed settings when given, and keeps the label of each piece', () => {
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, printBedSize: mm(100) },
    }));
    const proposed = {
      ...DEFAULT_BASEPLATE_PARAMS,
      splitOverride: { cols: [gridUnits(4)], rows: [gridUnits(3)] },
    };
    const live = checkBaseplate();
    expect(live.map((finding) => finding.code)).not.toContain('pieceOverBed');
    expect(checkBaseplate(proposed)[0]).toMatchObject({ code: 'pieceOverBed', count: 1 });
    const [piece] = checkBaseplateMembers(proposed);
    expect(piece?.members).toEqual([{ id: piece?.finding.names?.[0] }]);
    expect(checkBaseplateMembers().map((one) => one.finding)).toEqual(live);
  });

  it('checks a change on the proposed and the live settings, and marks what it adds', () => {
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, printBedSize: mm(100) },
    }));
    const live = DEFAULT_BASEPLATE_PARAMS;
    const proposed = {
      ...DEFAULT_BASEPLATE_PARAMS,
      splitOverride: { cols: [gridUnits(4)], rows: [gridUnits(3)] },
    };
    expect(baseplateAdapter.checkChange?.(plate(proposed), plate(live))).toEqual({
      findings: [
        { ...checkBaseplate(proposed)[0], added: true },
        { code: 'plateOverDrawer', severity: 'problem', mm: 8, added: false },
      ],
    });
    expect(baseplateAdapter.checkChange?.(plate(live), plate(proposed))).toEqual({
      findings: [{ code: 'plateOverDrawer', severity: 'problem', mm: 8, added: false }],
    });
  });

  it('marks a piece past the bed as added only when the live settings lack it', () => {
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, printBedSize: mm(100) },
    }));
    const halves = {
      ...DEFAULT_BASEPLATE_PARAMS,
      splitOverride: { cols: [gridUnits(2), gridUnits(2)], rows: [gridUnits(3)] },
    };
    const thirds = {
      ...DEFAULT_BASEPLATE_PARAMS,
      splitOverride: { cols: [gridUnits(1), gridUnits(1), gridUnits(2)], rows: [gridUnits(3)] },
    };
    expect(checkBaseplate(halves)[0]).toMatchObject({ code: 'pieceOverBed', count: 2 });
    const overDrawer = { code: 'plateOverDrawer', added: false };
    expect(baseplateAdapter.checkChange?.(plate(halves), plate(halves))).toMatchObject({
      findings: [{ code: 'pieceOverBed', added: false }, overDrawer],
    });
    expect(baseplateAdapter.checkChange?.(plate(thirds), plate(halves))).toMatchObject({
      findings: [{ code: 'pieceOverBed', count: 3, added: true }, overDrawer],
    });
  });

  it('checks each side of a change on its own grid shift', () => {
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        printBedSize: mm(110),
        printBedDepth: mm(300),
        drawer: {
          ...state.layout.drawer,
          measuredMm: undefined,
          outline: ARROW,
          gridShiftX: mm(-20),
        },
      },
    }));
    const halves = {
      ...DEFAULT_BASEPLATE_PARAMS,
      splitOverride: { cols: [gridUnits(2), gridUnits(2)], rows: [gridUnits(3)] },
    };
    const live = plate(halves, -20);
    const centred = plate(halves, 0);
    expect(baseplateAdapter.checkChange?.(centred, live)).toMatchObject({
      findings: [{ code: 'pieceOverBed', count: 2, added: true }],
    });
    expect(baseplateAdapter.checkChange?.(live, centred)).toMatchObject({
      findings: [{ code: 'pieceOverBed', count: 1, added: false }],
    });
  });

  it("adds the panel's warnings to the checks, and marks one that a change adds", () => {
    const deep = {
      ...DEFAULT_BASEPLATE_PARAMS,
      mountMagnets: { enabled: true, diameter: mm(6.5), depth: mm(4) },
    };
    const tooDeep = { code: 'mountMagnetsTooDeep', severity: 'warning', mm: 2.8 };
    expect(checkBaseplate(deep)).toContainEqual(tooDeep);
    expect(checkBaseplate().map((finding) => finding.code)).not.toContain('mountMagnetsTooDeep');
    expect(
      baseplateAdapter.checkChange?.(plate(deep), plate(DEFAULT_BASEPLATE_PARAMS))
    ).toMatchObject({ findings: expect.arrayContaining([{ ...tooDeep, added: true }]) });
  });

  it('checks each side of a change on its own Low-profile base', () => {
    const magnets = {
      ...DEFAULT_BASEPLATE_PARAMS,
      mountMagnets: { enabled: true, diameter: mm(6.5), depth: mm(2.5) },
    };
    const codes = (result: ReturnType<NonNullable<typeof baseplateAdapter.checkChange>>) =>
      'findings' in result
        ? result.findings.map((finding) => `${finding.code}:${String(finding.added)}`)
        : [];
    expect(checkBaseplate(magnets).map((finding) => finding.code)).not.toContain(
      'mountMagnetsTooDeep'
    );
    const turnedOn = baseplateAdapter.checkChange?.(
      plate(magnets, 0, true),
      plate(magnets, 0, false)
    );
    expect(turnedOn && codes(turnedOn)).toContain('mountMagnetsTooDeep:true');
    const turnedOff = baseplateAdapter.checkChange?.(
      plate(magnets, 0, false),
      plate(magnets, 0, true)
    );
    expect(turnedOff && codes(turnedOff)).not.toContain('mountMagnetsTooDeep:false');
  });

  it('reads what the baseplate page shows, with the checks of the live settings, and gives its hint', () => {
    useBaseplatePageStore.setState({
      wasmStatus: 'ready',
      generation: { status: 'complete', mesh: null, epoch: 2 },
    });
    const screen = baseplateAdapter.baseplateScreen?.();
    expect(screen).toEqual({
      build: 'built',
      proposal: false,
      failure: null,
      findings: checkBaseplate(),
    });
    expect(screen?.findings.map((finding) => finding.code)).toEqual(['plateOverDrawer']);
    expect(baseplateAdapter.onScreen?.()).toBe('warnings');
    const failed = { error: 'Fuse failed', vertices: null, normals: null, indices: null };
    useBaseplatePageStore.setState({
      generation: {
        status: 'error',
        mesh: { ...failed, edgeVertices: null, timingMs: 0 },
        epoch: 2,
      },
    });
    expect(baseplateAdapter.baseplateScreen?.()).toMatchObject({
      build: 'failed',
      failure: { message: 'Fuse failed', engine: false },
    });
    expect(baseplateAdapter.onScreen?.()).toBe('failedBuild');
    useLayoutStore.setState({ activeLayoutId: null });
    expect(baseplateAdapter.baseplateScreen?.()).toBeNull();
    expect(baseplateAdapter.onScreen?.()).toBeUndefined();
  });

  describe('the part of the plate in the read', () => {
    const selectedIn = (key?: string) =>
      baseplateAdapter.baseplateScreen?.(key === undefined ? undefined : { session: 0, key })
        ?.selected;
    const setPlate = (params: Partial<StoredBaseplateParams>): void =>
      useLayoutStore.getState().setBaseplateParams({ ...DEFAULT_BASEPLATE_PARAMS, ...params });
    const { setSelectedPart } = useBaseplatePageStore.getState();

    beforeEach(() => {
      setPlate({
        paddingLeft: mm(5.5),
        splitOverride: { cols: [gridUnits(1), gridUnits(3)], rows: [gridUnits(3)] },
      });
    });

    it('is the one that the question was asked at, not the one selected since', () => {
      setSelectedPart('piece:A1');
      setSelectedPart('piece:B1');
      expect(selectedIn('piece:A1')).toEqual({ kind: 'piece', label: 'A1', sizeMm: [47.5, 126] });
      expect(selectedIn()).toEqual({ kind: 'piece', label: 'B1', sizeMm: [126, 126] });
    });

    it('is a padding with its side, or the grid of a plate in one piece', () => {
      expect(selectedIn('padding:left')).toEqual({ kind: 'padding', side: 'left', sizeMm: [5.5] });
      expect(selectedIn('grid')).toBeUndefined();
      setPlate({});
      expect(selectedIn('grid')).toEqual({ kind: 'grid', sizeMm: [168, 126] });
    });

    it('is none when the plate no longer has it, also with another one selected', () => {
      expect(selectedIn()).toBeUndefined();
      setSelectedPart('piece:B1');
      for (const gone of ['piece:C1', 'padding:right', 'cutout:a']) {
        expect(baseplateAdapter.baseplateScreen?.({ session: 0, key: gone })).not.toHaveProperty(
          'selected'
        );
      }
    });
  });

  it('reads no screen and gives no hint when the checks throw', () => {
    const { settings } = useSettingsStore.getState();
    useSettingsStore.setState({
      settings: {
        ...settings,
        printSettings: undefined as unknown as typeof settings.printSettings,
      },
    });
    expect(() => checkBaseplate()).toThrow();
    expect(baseplateAdapter.baseplateScreen?.()).toBeNull();
    expect(baseplateAdapter.onScreen?.()).toBeUndefined();
  });

  it('has nothing to check without a layout of the reader', async () => {
    useLayoutStore.setState({ activeLayoutId: null });
    await expect(baseplateAdapter.check?.()).rejects.toBeInstanceOf(CheckUnavailable);
  });

  it('checks the live settings while a preview shows other ones', () => {
    useBaseplatePageStore.setState({
      tiling: { bedOverages: [] } as unknown as BaseplateTiling,
      previewParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(0) },
    });
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        printBedSize: mm(100),
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          splitOverride: { cols: [gridUnits(4)], rows: [gridUnits(3)] },
        },
      },
    }));
    expect(checkBaseplate()).toContainEqual(expect.objectContaining({ code: 'pieceOverBed' }));
  });

  it('previews the change on the settings as they are now', () => {
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingRight: mm(7) },
      },
    }));
    baseplateAdapter.preview?.({
      id: 'b',
      kind: 'change',
      title: 'Magnets',
      preview: null,
      data: {
        tool: 'baseplate',
        input: { summary: 'Magnets', set: [{ path: 'magnetHoles', value: true }] },
        layoutId: 'desk',
        changes: [],
        params: { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true },
      },
      unavailable: false,
    });
    expect(useBaseplatePageStore.getState().previewParams).toMatchObject({
      magnetHoles: true,
      paddingRight: 7,
    });
  });

  it('shows a preview only on the layout that the change was for', () => {
    const params = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(4) };
    baseplateAdapter.preview?.({
      id: 'b',
      kind: 'change',
      title: 'Pad',
      preview: null,
      data: { tool: 'baseplate', input: {}, layoutId: 'garage', changes: [], params },
      unavailable: false,
    });
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });

  it('previews proposed settings on the baseplate page, and ends the preview', () => {
    const params = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(4) };
    baseplateAdapter.preview?.({
      id: 'b',
      kind: 'change',
      title: 'Pad',
      preview: null,
      data: {
        tool: 'baseplate',
        input: { summary: 'Pad', set: [{ path: 'paddingLeft', value: 4 }] },
        layoutId: 'desk',
        changes: [],
        params,
      },
      unavailable: false,
    });
    expect(useBaseplatePageStore.getState().previewParams).toMatchObject({ paddingLeft: 4 });
    baseplateAdapter.clearPreview?.();
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });

  it('previews a grid without its half cell at its new size, while the drawer keeps its own', () => {
    useLayoutStore.setState(({ layout }) => ({
      layout: {
        ...layout,
        drawer: { ...layout.drawer, width: gridUnits(4.5) },
        baseplateParams: DEFAULT_BASEPLATE_PARAMS,
      },
    }));
    baseplateAdapter.preview?.({
      id: 'c',
      kind: 'change',
      title: 'Center',
      preview: null,
      data: {
        tool: 'baseplate',
        input: { summary: 'Center', center: 'wholeCells' },
        layoutId: 'desk',
        changes: [],
        params: null,
      },
      unavailable: false,
    });
    const { previewParams, previewResizesDrawer } = useBaseplatePageStore.getState();
    expect(previewParams).toMatchObject({ syncWithLayout: false, baseplateWidth: 4 });
    expect(previewResizesDrawer).toBe(true);
    expect(useLayoutStore.getState().layout.drawer.width).toBe(4.5);
    baseplateAdapter.clearPreview?.();
    expect(useBaseplatePageStore.getState()).toMatchObject({
      previewParams: null,
      previewResizesDrawer: false,
    });
  });

  it.each([true, false])(
    'builds the plate once for a card that resizes the drawer, and draws no other plate (synced: %s)',
    async (syncWithLayout) => {
      useLayoutStore.setState(({ layout }) => ({
        layout: {
          ...layout,
          drawer: { ...layout.drawer, width: gridUnits(4.5) },
          baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, syncWithLayout },
        },
      }));
      const set = [{ path: 'syncWithLayout', value: true }];
      const card = prepareBaseplateCall({
        id: 'c',
        name: 'propose_baseplate_changes',
        input: { summary: 'Center', center: 'wholeCells', ...(syncWithLayout ? {} : { set }) },
      });
      baseplateAdapter.preview?.(card);
      const widths = new Set<number>();
      const builds = new Set<object>();
      const { unmount } = renderHook(() => {
        useEndPreviewOnRestore();
        const preview = useBaseplatePageStore((state) => state.previewParams);
        builds.add(useLayoutStore(useShallow((state) => selectGenerationTriggers(state, preview))));
        widths.add(useShownPlateParams().width);
      });
      expect(builds.size).toBe(1);
      await act(() => applyBaseplateCall(card, createCqrsMutations(commandBus)));
      act(() => baseplateAdapter.clearPreview?.());
      expect(useLayoutStore.getState().layout.drawer.width).toBe(4);
      expect([...widths]).toEqual([4]);
      expect(builds.size).toBe(2);
      unmount();
    }
  );

  it('previews a grid shift with the plate settings, and ends both', () => {
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, drawer: { ...state.layout.drawer, outline: L_SHAPE } },
    }));
    baseplateAdapter.preview?.({
      id: 'b',
      kind: 'change',
      title: 'Even gaps',
      preview: null,
      data: {
        tool: 'baseplate',
        input: {
          summary: 'Even gaps',
          set: [
            { path: 'paddingLeft', value: 2 },
            { path: 'gridShiftX', value: 4 },
          ],
        },
        layoutId: 'desk',
        changes: [],
        params: null,
      },
      unavailable: false,
    });
    const page = useBaseplatePageStore.getState();
    expect(page.previewParams).toMatchObject({ paddingLeft: 2 });
    expect(page.previewGridShift).toEqual({ x: 4, y: 0 });
    baseplateAdapter.clearPreview?.();
    expect(useBaseplatePageStore.getState()).toMatchObject({
      previewParams: null,
      previewGridShift: null,
    });
  });

  const lowProfileCall = (set: { path: string; value: unknown }[]) => ({
    id: 'b',
    kind: 'change' as const,
    title: 'Low',
    preview: null,
    data: {
      tool: 'baseplate',
      input: { summary: 'Low', set },
      layoutId: 'desk',
      changes: [],
      params: null,
    },
    unavailable: false,
  });

  it('previews a Low-profile base with the plate settings, and ends both', () => {
    baseplateAdapter.preview?.(
      lowProfileCall([
        { path: 'magnetHoles', value: true },
        { path: 'lowProfileBase', value: true },
      ])
    );
    const page = useBaseplatePageStore.getState();
    expect(page.previewParams).toMatchObject({ magnetHoles: true });
    expect(page.previewLowProfile).toBe(true);
    baseplateAdapter.clearPreview?.();
    expect(useBaseplatePageStore.getState()).toMatchObject({
      previewParams: null,
      previewLowProfile: null,
    });
  });

  it('shows no Low-profile base under snap clips that a low plate cannot hold', () => {
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          magnetHoles: false,
          connectorNubs: true,
          connectorStyle: 'snapClip',
        },
      },
    }));
    baseplateAdapter.preview?.(lowProfileCall([{ path: 'lowProfileBase', value: true }]));
    expect(useBaseplatePageStore.getState().previewLowProfile).toBeNull();
  });
});
