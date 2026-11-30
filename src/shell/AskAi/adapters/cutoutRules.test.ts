import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useToolSets } from '@/features/bin-designer/components/panel/CutoutsSection/toolSets/useToolSets';
import type { BinParams, ToolSetSpec } from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { MIN_CUTOUT_SIZE } from '@/features/bin-designer/components/panel/CutoutsSection/geometryResize';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { TEXT_MAX_LENGTH } from '@/features/bin-designer/types/text';
import { MAX_TRAPEZOID_TAPER } from '@/features/bin-designer/types';
import type { Cutout } from '@/features/bin-designer/types';
import { CUTOUT_CHANGE_LIMITS, PROPOSE_CUTOUT_CHANGES } from '@/agent/contract';
import { resetAllStores } from '@/test/testUtils';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import { prepareDesignChanges } from '@/agent/reader/designChanges';
import { TYPE_BOUNDS } from '@/features/bin-designer/components/panel/TypeSection/useTypeSection';
import { validateCutouts } from '../../../../api/lib/designerCutoutValidation.js';
import { cutoutRules } from './cutoutRules';
import { DESIGN_RULES } from './designerChanges';
import { PROPOSE_CUTOUT_CHANGES as NAMED_IN_ADAPTER } from './designerAdapter';

type Settings = Record<string, unknown>;

const pocket = (id: string, extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout(id, 'rectangle', 5, 5, 10, 10),
  ...extra,
});
const params = (): Settings => useDesignerStore.getState().params as unknown as Settings;

beforeEach(() => {
  resetAllStores();
  useDesignerStore.getState().setParams({
    ...DEFAULT_BIN_PARAMS,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    // A tool set S: one generated part and two shapes of the reader's own in its group.
    cutouts: [
      pocket('a', { groupId: 'S', toolSetPart: 'pocket:10' }),
      pocket('b', { groupId: 'S' }),
      pocket('c', { groupId: 'S' }),
      pocket('d', { groupId: 'g' }),
      pocket('e', { groupId: 'g' }),
      pocket('m', { shape: 'mesh', meshId: 'asset' }),
    ],
    cutoutGroupNames: { S: 'Wrenches', g: 'Pair' },
    cutoutToolSets: {
      S: {
        family: 'combinationWrench',
        units: 'metric',
        sizes: ['10'],
        style: 'flat',
        clearanceMm: 0.5,
        labelSizeMm: 0,
      },
    },
    meshAssets: { asset: { sizeMm: [10, 10, 5], outlines: [] } },
  } as never);
});

describe('cutoutRules', () => {
  it('removes a pocket as the store does: a group of one dissolves, and unused names, sets and models go', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const steps = ['a', 'd', 'm'];
    const viaRules = steps.reduce((design, id) => rules.remove(design, id), params());
    for (const id of steps) useDesignerStore.getState().removeCutout(id);
    const store = params();
    for (const key of ['cutouts', 'cutoutGroupNames', 'cutoutToolSets', 'meshAssets']) {
      expect(viaRules[key], key).toEqual(store[key]);
    }
    // The set lost its last part, so its recipe went; the model went with its pocket.
    expect(store.cutoutToolSets).toBeUndefined();
    expect(store.meshAssets).toBeUndefined();
  });

  it('updates and adds a pocket as the store does', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const viaRules = rules.update(params(), 'b', { x: 30, rotation: 90 });
    useDesignerStore.getState().updateCutout('b', { x: 30, rotation: 90 });
    expect(viaRules.cutouts).toEqual(params().cutouts);

    const added = rules.add(params(), { shape: 'circle', x: 40, y: 2, width: 8, depth: 8 }, 'n');
    useDesignerStore.getState().addCutout(createDefaultCutout('n', 'circle', 40, 2, 8, 8));
    expect(added.cutouts).toEqual(params().cutouts);
  });

  it('adds a trapezoid with its taper, as the editor stores one', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const chisel = { shape: 'trapezoid', x: 40, y: 2, width: 12, depth: 30, taper: -0.3 } as const;
    const added = rules.add(params(), chisel, 'z');
    useDesignerStore
      .getState()
      .addCutout({ ...createDefaultCutout('z', 'trapezoid', 40, 2, 12, 30), taper: -0.3 });
    expect(added.cutouts).toEqual(params().cutouts);
    // A taper on any other shape stays out of the stored pocket.
    const round = rules.add(params(), { ...chisel, shape: 'circle', taper: 0.4 }, 'r');
    expect((round.cutouts as Cutout[]).find((c) => c.id === 'r')).not.toHaveProperty('taper');
  });

  it('refuses a caption that a longer label recentres past the floor corner', () => {
    const caption = { ...createDefaultCutout('cap', 'text', 1, 1, 10, 6), label: 'A' };
    useDesignerStore.getState().setParams({ cutouts: [caption] });
    const prepared = prepareCutoutChanges(
      params(),
      { summary: 'Relabel', set: [{ path: 'cap.label', value: 'ABCDEFGHIJKLMNOP' }] },
      cutoutRules(DESIGN_RULES)
    );
    expect(prepared).toMatchObject({
      kind: 'refused',
      data: { path: 'cap.label', reason: expect.stringContaining('off the floor') },
    });
  });

  it('keeps the limits of the tool to the editor, and its name to the contract', () => {
    expect(CUTOUT_CHANGE_LIMITS.SIZE_MIN_MM).toBe(MIN_CUTOUT_SIZE);
    expect(CUTOUT_CHANGE_LIMITS.LABEL).toBe(TEXT_MAX_LENGTH);
    expect(CUTOUT_CHANGE_LIMITS.TAPER).toBe(MAX_TRAPEZOID_TAPER);
    expect(NAMED_IN_ADAPTER).toBe(PROPOSE_CUTOUT_CHANGES);
  });
});

describe('a tool set', () => {
  const spec: ToolSetSpec = {
    family: 'combinationWrench',
    units: 'metric',
    sizes: ['8', '10'],
    style: 'flat',
    clearanceMm: 0.4,
    labelSizeMm: 5,
    fingerChannel: true,
  };

  // The parts as stored, with the ids that each add draws by chance set aside.
  const withoutIds = (design: Settings, setId: string) => ({
    cutouts: (design.cutouts as Cutout[]).map((c, i) => ({
      ...c,
      id: i,
      parentGroups: c.parentGroups?.map((g) => (g === setId ? 'set' : g)),
    })),
    cutoutToolSets: Object.fromEntries(
      Object.entries(design.cutoutToolSets as Record<string, ToolSetSpec>).map(([id, recipe]) => [
        id === setId ? 'set' : id,
        recipe,
      ])
    ),
  });

  const insertWithEditor = (): { readonly store: BinParams; readonly setId: string } => {
    const before = new Set(Object.keys(useDesignerStore.getState().params.cutoutToolSets ?? {}));
    const { result } = renderHook(() => useToolSets());
    act(() => {
      result.current.insertSet(spec);
    });
    const store = useDesignerStore.getState().params;
    const setId = Object.keys(store.cutoutToolSets ?? {}).find((id) => !before.has(id)) ?? '';
    return { store, setId };
  };

  it("places a set as the editor's Add a tool set does, on a bin that holds it", () => {
    useDesignerStore.getState().setParams({ width: 6, depth: 5, height: 8 });
    const before = params();
    let n = 0;
    const step = cutoutRules(DESIGN_RULES).toolSet(before, spec, {
      setId: 'S2',
      partId: () => `part${n++}`,
    });
    if (step.kind !== 'placed') throw new Error(JSON.stringify(step));
    const { store, setId } = insertWithEditor();
    expect([store.width, store.depth, store.height]).toEqual([6, 5, 8]);
    expect(withoutIds(step.params, 'S2')).toEqual(withoutIds(store as unknown as Settings, setId));
  });

  it("writes parts that cloud sync takes, at the editor's smallest engraved size", () => {
    expect(CUTOUT_CHANGE_LIMITS.TOOL_SET_LABEL_MIN_MM).toBe(TYPE_BOUNDS.fixedSize.min);
    useDesignerStore.getState().setParams({ width: 6, depth: 5, height: 8 });
    let n = 0;
    const step = cutoutRules(DESIGN_RULES).toolSet(
      params(),
      { ...spec, labelSizeMm: CUTOUT_CHANGE_LIMITS.TOOL_SET_LABEL_MIN_MM },
      { setId: 'S2', partId: () => `part${n++}` }
    );
    if (step.kind !== 'placed') throw new Error(JSON.stringify(step));
    expect(validateCutouts(step.params.cutouts)).toBeNull();
  });

  it('hands back the exact size and height that the editor grows the bin to', () => {
    const step = cutoutRules(DESIGN_RULES).toolSet(params(), spec, {
      setId: 'S2',
      partId: () => 'part',
    });
    const { store } = insertWithEditor();
    expect(step).toEqual({
      kind: 'grow',
      size: { width: store.width, depth: store.depth },
      height: store.height === DEFAULT_BIN_PARAMS.height ? null : store.height,
      fillHeld: false,
      topOffset: DEFAULT_BIN_PARAMS.cutoutConfig.topOffset,
    });
  });

  // A fill top under the rim, so a room that drops the fill top shows.
  const floorFill = {
    ...DEFAULT_BIN_PARAMS.cutoutConfig,
    fillReference: 'floor' as const,
    topOffset: 2,
  };
  it.each([
    ['a narrow bin', {}, ['width', 'depth']],
    ['a short, narrow bin', { height: 2 }, ['width', 'depth', 'height']],
    [
      'a short, narrow bin whose fill keeps its height from the floor',
      { height: 2, cutoutConfig: floorFill },
      ['width', 'depth', 'height', 'cutoutConfig.topOffset'],
    ],
  ])(
    'places the set on %s once propose_design_changes takes the room that the refusal names',
    (_, start, paths) => {
      // A fill held from the floor in the store would hold the new fill top on this write.
      useDesignerStore
        .getState()
        .setParams({ cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig } });
      useDesignerStore.getState().setParams(start);
      const input = {
        summary: 'Add wrenches',
        set: [
          {
            path: 'toolSet.1',
            value: { family: 'combinationWrench', units: 'metric', sizes: spec.sizes },
          },
        ],
      };
      const refused = prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES));
      if (refused.kind !== 'refused' || refused.data.outcome !== 'refused') throw new Error('fits');
      const room = refused.data.room ?? [];
      expect(room.map((change) => change.path)).toEqual(paths);
      const grown = prepareDesignChanges(
        params(),
        { summary: 'Make room', target: 'open', set: room },
        DESIGN_RULES
      );
      if (grown.kind !== 'preview') throw new Error(JSON.stringify(grown));
      const placed = prepareCutoutChanges(grown.params, input, cutoutRules(DESIGN_RULES));
      if (placed.kind !== 'preview') throw new Error(JSON.stringify(placed));
      // The editor's Add a tool set, on the same start design, ends at the same bin and fill.
      const { store, setId } = insertWithEditor();
      const binOf = (design: Settings) => {
        const { width, depth, height, cutoutConfig } = design as unknown as BinParams;
        return { width, depth, height, topOffset: cutoutConfig.topOffset };
      };
      expect(binOf(placed.params)).toEqual(binOf(store as unknown as Settings));
      const newSet = Object.keys(placed.params.cutoutToolSets as object).at(0) ?? '';
      expect(withoutIds(placed.params, newSet)).toEqual(
        withoutIds(store as unknown as Settings, setId)
      );
    }
  );

  it('says when the fill keeps its height from the floor', () => {
    const config = useDesignerStore.getState().params.cutoutConfig;
    useDesignerStore.getState().setParams({ cutoutConfig: { ...config, fillReference: 'floor' } });
    expect(
      cutoutRules(DESIGN_RULES).toolSet(params(), spec, { setId: 'S2', partId: () => 'part' })
    ).toMatchObject({ kind: 'grow', fillHeld: true });
  });
});
