import { beforeEach, describe, expect, it, vi } from 'vitest';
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
import {
  CUTOUT_CHANGE_LIMITS,
  KNIFE_HANDLE_SIDES,
  KNIFE_PRESET_IDS,
  PROPOSE_CUTOUT_CHANGES,
  type SmoothOp,
} from '@/agent/contract';
import { KNIFE_SLOT_PRESETS } from '@/features/bin-designer/components/panel/CutoutsSection/knifeSlotPresets';
import {
  KNIFE_SLOT_HANDLE_SIDES,
  knifeSlotCutout,
} from '@/features/bin-designer/utils/knifeSlotCutout';
import { resetAllStores } from '@/test/testUtils';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import { TYPE_BOUNDS } from '@/features/bin-designer/components/panel/TypeSection/useTypeSection';
import { validateCutouts } from '../../../../api/_lib/designerCutoutValidation.js';
import {
  ROUND_MAX_MM,
  ROUND_STEP_MM,
  SIMPLIFY_MAX_MM,
  SIMPLIFY_STEP_MM,
} from '@/features/bin-designer/components/OutlineCleanup/cleanupFrame';
import type { PathPoint } from '@/features/bin-designer/types';
import {
  cleanOutline,
  inwardDeviation,
  NO_CLEANUP,
  type CleanupSettings,
  type Region,
} from '@/shared/outlineCleanup';
import { handMadeOutlines, tracedOutlines } from '@/shared/outlineCleanup/testing/cleanupFixtures';
import { cutoutHoleRings, cutoutOutlineRing, rotateAbout } from '@/shared/utils/cutoutOutline';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { checkPockets } from '@/features/bin-designer/components/panel/CutoutsSection/pocketChecks';
import { cuttablePolyline, flattenPathToPolyline } from '@/shared/utils/pathCutoutOutline';
import { getPathBounds } from '@/features/bin-designer/components/panel/CutoutsSection/pathGeometry';
import type { Pt } from '@/shared/outlineCleanup';
import { binBoard } from '@/features/bin-designer/components/panel/CutoutsSection/packIntoBin';
import { cutoutRules } from './cutoutRules';
import { keepPhotoOutlines } from '@/features/ask-ai/utils/photoOutlineStore';
import { withScanFit } from '@/features/bin-designer/components/panel/CutoutsSection/scanImport/scanLanding';
import { SCAN_CLEARANCE_MM } from '@/shared/scanReview';
import { DESIGN_RULES } from './designerChanges';
import { PROPOSE_CUTOUT_CHANGES as NAMED_IN_ADAPTER } from './designerAdapter';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';
import { pointInPolygon } from '@/shared/utils/polygon';
import { isCutoutSocketMode } from '@/shared/utils/cutoutLabelSocketPlan';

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
    meshAssets: {
      asset: {
        name: 'asset',
        data: 'AAAA',
        triangleCount: 12,
        sizeMm: { x: 10, y: 10, z: 5 },
        outlines: [],
      },
    },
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

  it.each([
    ['socket', 'engrave', { labelMode: 'engrave' }],
    ['engrave', 'socket', { labelMode: 'socket', engraveLabel: true }],
  ] as const)(
    'turns a %s label to %s as the Label type control does',
    (from, to, control: Partial<Cutout>) => {
      const rules = cutoutRules(DESIGN_RULES);
      useDesignerStore.getState().updateCutout('d', { labelMode: from, label: '' });
      const set = [{ path: 'd.labelMode', value: to }];
      const prepared = prepareCutoutChanges(params(), { summary: 'Label', set }, rules);
      if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
      useDesignerStore.getState().updateCutout('d', control);
      expect(prepared.params.cutouts).toEqual(params().cutouts);
      const placed = (params().cutouts as Cutout[]).find((c) => c.id === 'd');
      expect(placed !== undefined && isCutoutSocketMode(placed)).toBe(to === 'socket');
    }
  );

  it("hides and shows a pocket as the shape list's Hide and Show do", () => {
    const rules = cutoutRules(DESIGN_RULES);
    const hidden = rules.update(params(), 'b', { hidden: true });
    useDesignerStore.getState().hideCutouts(['b']);
    expect(hidden.cutouts).toEqual(params().cutouts);

    const shown = rules.update(hidden, 'b', { hidden: false });
    useDesignerStore.getState().showCutouts(['b']);
    expect(shown.cutouts).toEqual(params().cutouts);
  });

  it('refuses to show a hidden pocket whose cut would reach past the floor', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const { width } = rules.floor(params());
    // The bin shrank while the pocket was hidden, so its cut now ends 5 mm past the wall.
    useDesignerStore
      .getState()
      .setParams({ cutouts: [pocket('x', { x: width - 5, hidden: true })] });
    expect(rules.offFloor(params()).ids).toEqual([]);
    const show = { summary: 'Show it', set: [{ path: 'x.hidden', value: false }] };
    expect(prepareCutoutChanges(params(), show, rules)).toMatchObject({
      kind: 'refused',
      data: { path: 'x.hidden', reason: expect.stringContaining('"x" past the floor') },
    });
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

  it('names the knife presets of the editor', () => {
    expect(KNIFE_PRESET_IDS).toEqual(KNIFE_SLOT_PRESETS.map((preset) => preset.id));
    expect(KNIFE_HANDLE_SIDES).toEqual(KNIFE_SLOT_HANDLE_SIDES);
  });

  it('adds a knife slot as the editor makes it from its preset', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const santoku = {
      shape: 'knifeSlot',
      preset: 'santoku7',
      x: 40,
      y: 2,
      rotation: 90,
      handleSide: 'start',
      label: 'Santoku',
    } as const;
    const added = rules.add(params(), santoku, 'k');
    const slot = knifeSlotCutout({
      id: 'k',
      presetId: 'santoku7',
      handleSide: 'start',
      x: 40,
      y: 2,
      quarterTurns: 1,
    });
    if (slot === undefined) throw new Error('no santoku7 preset');
    useDesignerStore.getState().addCutout({ ...slot, label: 'Santoku' });
    expect(added.cutouts).toEqual(params().cutouts);

    const enclosed = rules.add(params(), { ...santoku, handleSide: 'enclosed' }, 'q');
    const knife = (enclosed.cutouts as Cutout[]).find((c) => c.id === 'q')?.knife;
    expect(knife).toMatchObject({ presetId: 'santoku7' });
    expect(knife).not.toHaveProperty('openEnd');
  });

  it('refuses a knife slot deeper than the fill with the height whose fill holds it', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const set = [
      {
        path: 'new.1',
        value: { shape: 'knifeSlot', preset: 'paring', x: 5, y: 5, handleSide: 'end' },
      },
    ];
    const wide = DESIGN_RULES.write(params(), { width: 3 }, ['width']);
    const refused = prepareCutoutChanges(wide, { summary: 'Paring', set }, rules);
    if (refused.kind !== 'refused' || refused.data.outcome !== 'refused')
      throw new Error(JSON.stringify(refused));
    const height = refused.data.room?.find((change) => change.path === 'height')?.value;
    if (height === undefined) throw new Error(JSON.stringify(refused));
    expect(height).toBeGreaterThan(Number(wide.height));
    const taller = DESIGN_RULES.write(wide, { height }, ['height']);
    const grown = prepareCutoutChanges(taller, { summary: 'Paring', set }, rules);
    if (grown.kind !== 'preview') throw new Error(JSON.stringify(grown));
    const shorter = DESIGN_RULES.write(wide, { height: height - 1 }, ['height']);
    expect(prepareCutoutChanges(shorter, { summary: 'Paring', set }, rules)).toMatchObject({
      kind: 'refused',
      data: { room: [{ path: 'height', value: height }] },
    });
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
    expect(CUTOUT_CHANGE_LIMITS.SMOOTH_SIMPLIFY_MAX_MM).toBe(SIMPLIFY_MAX_MM);
    expect(CUTOUT_CHANGE_LIMITS.SMOOTH_ROUND_MAX_MM).toBe(ROUND_MAX_MM);
    expect(CUTOUT_CHANGE_LIMITS.SMOOTH_SIMPLIFY_STEP_MM).toBe(SIMPLIFY_STEP_MM);
    expect(CUTOUT_CHANGE_LIMITS.SMOOTH_ROUND_STEP_MM).toBe(ROUND_STEP_MM);
  });
});

/** The stored box of a path, as the editor writes it. */
const boundsOf = (path: PathPoint[]) => {
  const b = getPathBounds(path);
  return { x: b.minX, y: b.minY, width: b.maxX - b.minX, depth: b.maxY - b.minY };
};

describe('an Outline cleanup', () => {
  /**
   * What still counts as no inward deviation at all, in mm. Turning an outline into the
   * bin and back moves its points by float rounding, and where a squared edge sits on the
   * outermost point that it squares, the gauge's exact test reads that as a miss of half its
   * 0.02 mm sample spacing. A fit that strays reads far past it, as the test below shows.
   */
  const NONE_MM = 0.01 + 1e-3;
  const corner = (p: { x: number; y: number }): PathPoint => ({
    x: p.x,
    y: p.y,
    handleIn: null,
    handleOut: null,
    symmetric: false,
  });
  const traced = (region: Region, rotation: number): Cutout => {
    const xs = region.outline.map((p) => p.x);
    const ys = region.outline.map((p) => p.y);
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return pocket('t', {
      shape: 'path',
      x,
      y,
      width: Math.max(...xs) - x,
      depth: Math.max(...ys) - y,
      rotation,
      path: region.outline.map(corner),
      holes: region.holes.length > 0 ? region.holes.map((h) => h.map(corner)) : undefined,
    });
  };
  // The pocket as the builder cuts it, turned about the middle of its stored size.
  const cut = (c: Cutout): Region => ({
    outline: (cutoutOutlineRing(c) ?? []).map(([x, y]) => ({ x, y })),
    holes: cutoutHoleRings(c).map((ring) => ring.map(([x, y]) => ({ x, y }))),
  });
  // The same with its curves kept, so the gauge flattens them as finely as it needs.
  const curved = (c: Cutout) => {
    const [cx, cy] = [c.x + c.width / 2, c.y + c.depth / 2];
    const handle = (h: PathPoint['handleIn']) => {
      if (!h) return null;
      const [dx, dy] = rotateAbout(h.dx, h.dy, 0, 0, c.rotation);
      return { dx, dy };
    };
    const turn = (ring: readonly PathPoint[]) =>
      ring.map((p) => {
        const [x, y] = rotateAbout(p.x, p.y, cx, cy, c.rotation);
        return { ...p, x, y, handleIn: handle(p.handleIn), handleOut: handle(p.handleOut) };
      });
    return { path: turn(c.path ?? []), holes: (c.holes ?? []).map(turn) };
  };
  const SETTINGS = [
    { simplify: 0.5, curves: true },
    { simplify: 1, straighten: true },
    { simplify: 0.3, roundInside: 2 },
  ];
  const OUTLINES: [string, Region][] = [...tracedOutlines(), ...handMadeOutlines()];
  const smoothOf = (region: Region, rotation: number, op: Omit<SmoothOp, 'id'>) =>
    cutoutRules(DESIGN_RULES).smooth(
      { ...params(), cutouts: [traced(region, rotation)] },
      { id: 't', ...op }
    );

  it('cleans a traced pocket through the tool, with the cleanup on the card before the pocket', () => {
    const [, blob] = handMadeOutlines().find(([name]) => name === 'a lumpy blob') ?? [];
    if (!blob) throw new Error('no blob');
    const inBin = (p: { x: number; y: number }) => ({ x: p.x + 60, y: p.y + 60 });
    const original = traced({ outline: blob.outline.map(inBin), holes: [] }, 0);
    useDesignerStore.getState().setParams({ width: 3, depth: 3, cutouts: [original] });
    const op = { id: 't', simplify: 0.5, curves: true };
    const prepared = prepareCutoutChanges(
      params(),
      { summary: 'Smooth', set: [{ path: 'smooth.1', value: op }] },
      cutoutRules(DESIGN_RULES)
    );
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    expect(prepared.changes.map((change) => change.path)).toEqual(['smooth.1', 'cutouts.t']);
    const after = (prepared.params.cutouts as Cutout[])[0];
    expect(after.path?.length).toBeLessThan(original.path?.length ?? 0);
    expect(inwardDeviation(curved(after), cut(original))).toBeLessThan(NONE_MM);
  });

  // A bumpy disc by the right wall, and one beside it; the hold pushes a cleaned outline out.
  const disc = (cx: number, cy: number): Region => ({
    outline: Array.from({ length: 2000 }, (_, i) => {
      const t = (2 * Math.PI * i) / 2000;
      const r = 20 + 0.3 * Math.sin(40 * t);
      return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
    }),
    holes: [],
  });
  const tool = cutoutRules(DESIGN_RULES);
  const smoothAll = (ids: string[], op: Omit<SmoothOp, 'id'>) =>
    prepareCutoutChanges(
      params(),
      {
        summary: 'Smooth',
        set: ids.map((id, i) => ({ path: `smooth.${i + 1}`, value: { id, ...op } })),
      },
      tool
    );

  it('refuses a cleanup that reaches past the wall', () => {
    useDesignerStore.getState().setParams({ width: 3, depth: 3, cutouts: [] });
    const wall = tool.floor(params()).width;
    const near = { ...traced(disc(wall - 20.3 - 0.3, 60), 0), id: 'w' };
    useDesignerStore.getState().setParams({ cutouts: [near] });
    expect(tool.offFloor(params()).ids).toEqual([]);
    expect(smoothAll(['w'], { simplify: 2, curves: true })).toMatchObject({
      kind: 'refused',
      data: { path: 'smooth.1', reason: expect.stringContaining('past the floor') },
    });
  });

  it('refuses a cleanup that thins the plastic between two pockets', () => {
    useDesignerStore.getState().setParams({ width: 3, depth: 3, cutouts: [] });
    const left = { ...traced(disc(30, 60), 0), id: 'l' };
    const right = { ...traced(disc(30 + 40.6 + 1.5, 60), 0), id: 'r' };
    useDesignerStore.getState().setParams({ cutouts: [left, right] });
    expect(tool.issues(params()).filter((issue) => issue.kind === 'thin')).toEqual([]);
    expect(smoothAll(['l', 'r'], { simplify: 2, straighten: true })).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringContaining('mm of plastic between pockets') },
    });
  });

  const jagged = (x0: number, x1: number, y: number, dy: number): PathPoint[] => {
    const n = Math.round(Math.abs(x1 - x0) / 0.6);
    return Array.from({ length: n + 1 }, (_, i) =>
      corner({ x: x0 + ((x1 - x0) * i) / n, y: y + (i % 2 === 0 ? 0 : dy) })
    );
  };
  const solidBin = (cutouts: Cutout[]) =>
    useDesignerStore.getState().setParams({
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 3,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      cutouts,
    } as never);

  it('refuses a cleanup that thins an island of the pocket below what prints', () => {
    // A 1.6 mm island whose long edges dip 0.3 mm into it: the hold keeps it inside them.
    const island = [...jagged(30, 50, 34.2, 0.3), ...jagged(50, 30, 35.8, -0.3)];
    const square = [
      { x: 20, y: 20 },
      { x: 60, y: 20 },
      { x: 60, y: 50 },
      { x: 20, y: 50 },
    ];
    solidBin([
      pocket('i', {
        shape: 'path',
        x: 20,
        y: 20,
        width: 40,
        depth: 30,
        path: square.map(corner),
        holes: [island],
      }),
    ]);
    const thinIslands = (design: Settings) =>
      checkPockets(
        (design as unknown as BinParams).cutouts,
        design as unknown as BinParams,
        binBoard(design as unknown as BinParams)
      ).filter((issue) => issue.kind === 'island').length;
    expect(thinIslands(params())).toBe(0);
    expect(smoothAll(['i'], { simplify: 0.5 })).toMatchObject({
      kind: 'refused',
      data: { path: 'smooth.1', reason: expect.stringContaining('too thin to print') },
    });
  });

  it('refuses a cleanup that thins one island while it drops a thinner one', () => {
    // A: a 0.9 mm strip, a finding already. B: a 2 mm bar with a 0.5 mm notch in each long edge.
    const strip = [
      { x: 25, y: 24 },
      { x: 55, y: 24 },
      { x: 55, y: 24.9 },
      { x: 25, y: 24.9 },
    ].map(corner);
    const bar = [
      { x: 30, y: 34 },
      { x: 39.5, y: 34 },
      { x: 40, y: 34.5 },
      { x: 40.5, y: 34 },
      { x: 50, y: 34 },
      { x: 50, y: 36 },
      { x: 40.5, y: 36 },
      { x: 40, y: 35.5 },
      { x: 39.5, y: 36 },
      { x: 30, y: 36 },
    ].map(corner);
    const square = [
      { x: 20, y: 20 },
      { x: 60, y: 20 },
      { x: 60, y: 50 },
      { x: 20, y: 50 },
    ];
    solidBin([
      pocket('i', {
        shape: 'path',
        x: 20,
        y: 20,
        width: 40,
        depth: 30,
        path: square.map(corner),
        holes: [strip, bar],
      }),
    ]);
    expect(smoothAll(['i'], { simplify: 1.5 })).toMatchObject({
      kind: 'refused',
      data: { path: 'smooth.1', reason: expect.stringContaining('too thin to print') },
    });
  });

  // The builder cuts an outline that crosses itself as its box, and leaves out such an island.
  it('refuses a pocket with a ring that crosses itself, which the builder does not cut as drawn', () => {
    const square = [
      { x: 20, y: 20 },
      { x: 60, y: 20 },
      { x: 60, y: 50 },
      { x: 20, y: 50 },
    ].map(corner);
    const looped = [
      { x: 20, y: 20 },
      { x: 60, y: 20 },
      { x: 60, y: 50 },
      { x: 30, y: 50 },
      { x: 35, y: 45 },
      { x: 35, y: 52 },
      { x: 20, y: 50 },
    ].map(corner);
    const loopedIsland = [
      { x: 30, y: 30 },
      { x: 50, y: 30 },
      { x: 50, y: 40 },
      { x: 40, y: 40 },
      { x: 45, y: 35 },
      { x: 45, y: 42 },
      { x: 30, y: 40 },
    ].map(corner);
    expect(cuttablePolyline(looped)).toBeNull();
    expect(cuttablePolyline(loopedIsland)).toBeNull();
    const cases: [PathPoint[], PathPoint[][] | undefined][] = [
      [looped, undefined],
      [square, [loopedIsland]],
    ];
    for (const [path, holes] of cases) {
      solidBin([pocket('x', { shape: 'path', x: 20, y: 20, width: 40, depth: 32, path, holes })]);
      expect(smoothAll(['x'], { simplify: 1 })).toMatchObject({
        kind: 'refused',
        data: { path: 'smooth.1', reason: expect.stringContaining('crosses itself') },
      });
    }
  });

  it('measures a thin island against the island it comes from, not one whose box holds it', () => {
    const square = [
      { x: 10, y: 10 },
      { x: 110, y: 10 },
      { x: 110, y: 110 },
      { x: 10, y: 110 },
    ].map(corner);
    // A U-shaped island, and a 0.9 mm strip in its notch: a finding already, left as it was.
    const u = [
      { x: 30, y: 30 },
      { x: 90, y: 30 },
      { x: 90, y: 90 },
      { x: 70, y: 90 },
      { x: 70, y: 50 },
      { x: 50, y: 50 },
      { x: 50, y: 90 },
      { x: 30, y: 90 },
    ].map(corner);
    const strip = [
      { x: 59.55, y: 55 },
      { x: 60.45, y: 55 },
      { x: 60.45, y: 85 },
      { x: 59.55, y: 85 },
    ].map(corner);
    solidBin([
      pocket('u', {
        shape: 'path',
        x: 10,
        y: 10,
        width: 100,
        depth: 100,
        path: square,
        holes: [u, strip],
      }),
    ]);
    expect(tool.smooth(params(), { id: 'u', simplify: 0.5 })).toMatchObject({
      outcome: 'smoothed',
    });
  });

  it('charges a cleanup what its pocket cost as it stood, by length and by points', () => {
    // A jagged ring: its cleanup runs far shorter than it did.
    const jaggedRing = Array.from({ length: 200 }, (_, i) => {
      const t = (2 * Math.PI * i) / 200;
      const r = 20 + (i % 2 === 0 ? 0 : 1.5);
      return corner({ x: 32 + r * Math.cos(t), y: 32 + r * Math.sin(t) });
    });
    solidBin([
      pocket('j', { shape: 'path', x: 10, y: 10, width: 44, depth: 44, path: jaggedRing }),
    ]);
    const length = jaggedRing.reduce(
      (sum, p, i) =>
        sum + Math.hypot(jaggedRing[(i + 1) % 200].x - p.x, jaggedRing[(i + 1) % 200].y - p.y),
      0
    );
    const step = tool.smooth(params(), { id: 'j', simplify: 2 });
    if (step.outcome !== 'smoothed') throw new Error(step.outcome);
    expect(step.cost).toBeCloseTo(length + 200 * CUTOUT_CHANGE_LIMITS.SMOOTH_POINT_COST, 6);
    // Four such pockets: their cleanups would fit one call, as they stood they do not.
    expect(3 * step.cost).toBeLessThanOrEqual(CUTOUT_CHANGE_LIMITS.SMOOTH_COST);
    expect(4 * step.cost).toBeGreaterThan(CUTOUT_CHANGE_LIMITS.SMOOTH_COST);
    const corners: [number, number][] = [
      [0, 0],
      [54, 0],
      [0, 54],
      [54, 54],
    ];
    solidBin(
      corners.map(([dx, dy], i) =>
        pocket(`j${i}`, {
          shape: 'path',
          x: 10 + dx,
          y: 10 + dy,
          width: 44,
          depth: 44,
          path: jaggedRing.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
        })
      )
    );
    expect(smoothAll(['j0', 'j1', 'j2', 'j3'], { simplify: 2 })).toMatchObject({
      data: { path: 'smooth.4', reason: expect.stringContaining('in a later call') },
    });
  });

  it('charges each point of a detailed ring, as the cleanup pays for each', () => {
    // 64 islands of 200 curved anchors run short, but cut to 12 chords for each curve.
    const tiny = (cx: number, cy: number) =>
      Array.from({ length: 200 }, (_, i) => {
        const t = (2 * Math.PI * i) / 200;
        return {
          x: cx + 0.8 * Math.cos(t),
          y: cy + 0.8 * Math.sin(t),
          handleIn: { dx: 0.004 * Math.sin(t), dy: -0.004 * Math.cos(t) },
          handleOut: { dx: -0.004 * Math.sin(t), dy: 0.004 * Math.cos(t) },
          symmetric: true,
        };
      });
    const holes = Array.from({ length: 64 }, (_, h) =>
      tiny(25 + (h % 8) * 4, 25 + Math.floor(h / 8) * 4)
    );
    const square = [
      { x: 20, y: 20 },
      { x: 60, y: 20 },
      { x: 60, y: 60 },
      { x: 20, y: 60 },
    ].map(corner);
    solidBin([
      pocket('d', { shape: 'path', x: 20, y: 20, width: 40, depth: 40, path: square, holes }),
    ]);
    const step = tool.smooth(
      params(),
      { id: 'd', simplify: 0.5 },
      CUTOUT_CHANGE_LIMITS.SMOOTH_COST
    );
    expect(step).toMatchObject({ outcome: 'tooLarge' });
  });

  it('refuses a pocket whose outline and islands run past the room, after the refusals of its kind', () => {
    solidBin([{ ...traced(disc(60, 60), 0), id: 'r' }]);
    expect(tool.smooth(params(), { id: 'r', simplify: 0.5 }, 10)).toMatchObject({
      outcome: 'tooLarge',
      // A bumpy disc of radius 20 runs a little past its circle.
      cost: expect.toSatisfy((cost: number) => cost > 2 * Math.PI * 20),
    });
    solidBin([{ ...traced(disc(60, 60), 0), id: 'r', toolSetPart: 'pocket:10' }]);
    expect(tool.smooth(params(), { id: 'r', simplify: 0.5 }, 0)).toEqual({
      outcome: 'toolSetPart',
    });
    const looped = [
      { x: 20, y: 20 },
      { x: 60, y: 20 },
      { x: 60, y: 50 },
      { x: 30, y: 50 },
      { x: 35, y: 45 },
      { x: 35, y: 52 },
      { x: 20, y: 50 },
    ].map(corner);
    solidBin([pocket('r', { shape: 'path', x: 20, y: 20, width: 40, depth: 32, path: looped })]);
    expect(tool.smooth(params(), { id: 'r', simplify: 0.5 }, 0)).toEqual({ outcome: 'uncut' });
    const member = (id: string, zIndex: number) => ({
      ...traced(disc(60, 60), 0),
      id,
      groupId: 'G',
      groupOp: 'subtract' as const,
      zIndex,
    });
    solidBin([member('back', 0), member('r', 1)]);
    expect(tool.smooth(params(), { id: 'r', simplify: 0.5 }, 0)).toEqual({
      outcome: 'cutsAway',
      op: 'subtract',
    });
  });

  // The builder cuts each curve as 12 chords; where a curve bows into the pocket, they reach past it.
  it.each([0, 30, 90])('holds the original as the builder cuts it, turned %i°', (rotation) => {
    const at = (x: number, y: number, handleIn?: Pt, handleOut?: Pt): PathPoint => ({
      x,
      y,
      handleIn: handleIn ? { dx: handleIn.x, dy: handleIn.y } : null,
      handleOut: handleOut ? { dx: handleOut.x, dy: handleOut.y } : null,
      symmetric: false,
    });
    // The top bows out of the pocket, its peak off its middle and between the builder's chords,
    // so the box of the curve and the box of its chords have different middles.
    const path = [
      at(30, 30),
      at(110, 30),
      at(110, 70, undefined, { x: -10, y: 40 }),
      at(30, 70, { x: 50, y: 10 }),
    ];
    const original = {
      ...pocket('b', { shape: 'path', path, rotation }),
      ...boundsOf(path),
    };
    solidBin([original]);
    // Both cuts in the bin's frame, turned about the middle of each pocket's stored box.
    const inBin = (c: Cutout) =>
      flattenPathToPolyline(c.path ?? []).map((p) => {
        const [x, y] = rotateAbout(p.x, p.y, c.x + c.width / 2, c.y + c.depth / 2, c.rotation);
        return { x, y };
      });
    const gap = (poly: Pt[], p: Pt) =>
      Math.min(
        ...poly.map((a, i) => {
          const b = poly[(i + 1) % poly.length];
          const [dx, dy] = [b.x - a.x, b.y - a.y];
          const t = Math.max(
            0,
            Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))
          );
          return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
        })
      );
    for (const op of [{ simplify: 0.05 }, { simplify: 0.3 }, { simplify: 0.05, curves: true }]) {
      const step = tool.smooth(params(), { id: 'b', ...op });
      if (step.outcome !== 'smoothed') throw new Error(`${JSON.stringify(op)}: ${step.outcome}`);
      const cut = inBin((step.params.cutouts as Cutout[])[0]);
      const outside = ringAlong(inBin(original), 0.02).reduce(
        (worst, p) => (pointInPolygon(p, cut) ? worst : Math.max(worst, gap(cut, p))),
        0
      );
      expect(outside, JSON.stringify(op)).toBeLessThan(1e-3);
    }
  });

  it('leaves the island check out for a hidden pocket, which the builder does not cut', () => {
    const bar = [
      { x: 30, y: 34 },
      { x: 39.5, y: 34 },
      { x: 40, y: 34.5 },
      { x: 40.5, y: 34 },
      { x: 50, y: 34 },
      { x: 50, y: 36 },
      { x: 40.5, y: 36 },
      { x: 40, y: 35.5 },
      { x: 39.5, y: 36 },
      { x: 30, y: 36 },
    ].map(corner);
    const square = [
      { x: 20, y: 20 },
      { x: 60, y: 20 },
      { x: 60, y: 50 },
      { x: 20, y: 50 },
    ].map(corner);
    const notched = {
      shape: 'path' as const,
      x: 20,
      y: 20,
      width: 40,
      depth: 30,
      path: square,
      holes: [bar],
    };
    solidBin([pocket('i', notched)]);
    expect(tool.smooth(params(), { id: 'i', simplify: 1.5 })).toMatchObject({ outcome: 'worse' });
    solidBin([pocket('i', { ...notched, hidden: true })]);
    expect(tool.smooth(params(), { id: 'i', simplify: 1.5 })).toMatchObject({
      outcome: 'smoothed',
    });
    // The builder cuts the back of a subtract group where the front leaves it, and an
    // intersect group where its shapes overlap: an island there prints.
    const partners = {
      subtract: pocket('f', { x: 22, y: 22, width: 4, depth: 4, groupId: 'G', zIndex: 1 }),
      intersect: pocket('f', { x: 25, y: 30, width: 30, depth: 10, groupId: 'G', zIndex: 1 }),
    };
    for (const groupOp of ['subtract', 'intersect'] as const) {
      solidBin([
        pocket('i', { ...notched, groupId: 'G', groupOp, zIndex: 0 }),
        { ...partners[groupOp], groupOp },
      ]);
      expect(tool.smooth(params(), { id: 'i', simplify: 1.5 }), groupOp).toMatchObject({
        outcome: 'worse',
      });
    }
  });

  // The hold reads an island past the outline as pocket to cover, and runs the push far out.
  it('refuses a pocket whose islands cross its outline or each other, or lie outside it', () => {
    const bezierCircle = (cx: number, cy: number, r: number): PathPoint[] =>
      Array.from({ length: 8 }, (_, i) => {
        const t = (2 * Math.PI * i) / 8;
        const h = (4 / 3) * Math.tan(Math.PI / 16) * r;
        const [tx, ty] = [-Math.sin(t) * h, Math.cos(t) * h];
        return {
          x: cx + r * Math.cos(t),
          y: cy + r * Math.sin(t),
          handleIn: { dx: -tx, dy: -ty },
          handleOut: { dx: tx, dy: ty },
          symmetric: true,
        };
      });
    const square = (cx: number, cy: number) =>
      [
        { x: cx - 3, y: cy - 3 },
        { x: cx + 3, y: cy - 3 },
        { x: cx + 3, y: cy + 3 },
        { x: cx - 3, y: cy + 3 },
      ].map(corner);
    const cases: [string, PathPoint[][]][] = [
      ['across the outline', [square(200, 170)]],
      ['outside it', [square(206, 170)]],
      ['across each other', [square(170, 170), square(173, 172)]],
      [
        'one in another',
        [
          square(170, 170),
          square(170, 170).map((p) => ({
            ...p,
            x: (p.x - 170) / 3 + 170,
            y: (p.y - 170) / 3 + 170,
          })),
        ],
      ],
      // Snapped onto two anchors of the outline, which the builder's chords keep as corners.
      [
        'on two corners of the outline',
        [
          [
            { x: 190, y: 175 },
            { x: 200, y: 170 },
            { x: 210, y: 210 },
            { x: 170, y: 200 },
            { x: 175, y: 190 },
          ].map(corner),
        ],
      ],
    ];
    for (const [name, holes] of cases) {
      useDesignerStore.getState().setParams({
        ...DEFAULT_BIN_PARAMS,
        width: 8,
        depth: 8,
        style: 'solid',
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
        cutouts: [
          pocket('p', {
            shape: 'path',
            x: 140,
            y: 140,
            width: 60,
            depth: 60,
            path: bezierCircle(170, 170, 30),
            holes,
          }),
        ],
      } as never);
      expect(
        tool.smooth(params(), { id: 'p', simplify: 0.4, curves: true, roundInside: 0.5 }),
        name
      ).toEqual({ outcome: 'tangled' });
    }
    // Islands apart and inside, as a traced tool's are, still get their cleanup.
    useDesignerStore.getState().setParams({
      cutouts: [
        pocket('p', {
          shape: 'path',
          x: 140,
          y: 140,
          width: 60,
          depth: 60,
          path: bezierCircle(170, 170, 30),
          holes: [square(160, 170), square(180, 170)],
        }),
      ],
    });
    expect(
      tool.smooth(params(), { id: 'p', simplify: 0.4, curves: true, roundInside: 0.5 })
    ).toMatchObject({ outcome: 'smoothed' });
  });

  // Tiny islands packed closer than the gauge's cells: each search reads hundreds of edges.
  // The search for a hold ends under the limit: the test that the islands lie apart takes the rest.
  it('stops a pocket whose islands crowd into a few cells, with the test of its islands in the count', () => {
    const disc = (cx: number, cy: number) =>
      Array.from({ length: 60 }, (_, i) => {
        const t = (2 * Math.PI * i) / 60;
        return corner({ x: cx + 0.01 * Math.cos(t), y: cy + 0.01 * Math.sin(t) });
      });
    const holes = Array.from({ length: 100 }, (_, j) =>
      disc(30 + (j % 10) * 0.022, 26 + Math.floor(j / 10) * 0.022)
    );
    const outline = [
      { x: 20, y: 20 },
      { x: 120, y: 20 },
      { x: 120, y: 35 },
      { x: 20, y: 35 },
    ].map(corner);
    useDesignerStore.getState().setParams({
      ...DEFAULT_BIN_PARAMS,
      width: 8,
      depth: 8,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      cutouts: [
        pocket('g', { shape: 'path', x: 20, y: 20, width: 100, depth: 15, path: outline, holes }),
      ],
    } as never);
    const start = cpuTimeMs();
    expect(
      tool.smooth(params(), { id: 'g', simplify: 0.3 }, CUTOUT_CHANGE_LIMITS.SMOOTH_COST)
    ).toEqual({ outcome: 'slow' });
    expect(cpuTimeMs() - start).toBeLessThan(timeBudget(3000));
  });

  /** A comb of `count` teeth that stand `tall` on a 5 mm back, `gap` apart at `pitch`. */
  const comb = (count: number, pitch: number, gap: number, tall: number): Cutout => {
    const teeth = Array.from({ length: count }, (_, t) => {
      const x = 30 + t * pitch;
      return [
        { x, y: 30 },
        { x, y: 30 + tall },
        { x: x + pitch - gap, y: 30 + tall },
        { x: x + pitch - gap, y: 30 },
      ];
    }).flat();
    const end = 30 + count * pitch;
    const outline = [...teeth, { x: end, y: 30 }, { x: end, y: 25 }, { x: 30, y: 25 }];
    return pocket('k', {
      shape: 'path',
      x: 30,
      y: 25,
      width: count * pitch,
      depth: tall + 5,
      path: outline.map(corner),
    });
  };
  const smoothComb = (simplify: number) =>
    tool.smooth(params(), { id: 'k', simplify }, CUTOUT_CHANGE_LIMITS.SMOOTH_COST);

  // No fit of such teeth holds them, so the hold pushes and measures to its last try.
  it('stops a cleanup that finds no hold at its work limit, and the smaller simplify that it names works', () => {
    solidBin([comb(15, 0.3, 0.15, 8)]);
    const start = cpuTimeMs();
    expect(smoothComb(0.3)).toEqual({ outcome: 'slow' });
    const first = cpuTimeMs() - start;
    expect(first).toBeLessThan(timeBudget(3000));
    // The card, the preview and Apply each ask: only the first pays for the search.
    const again = cpuTimeMs();
    expect(smoothComb(0.3)).toEqual({ outcome: 'slow' });
    expect(cpuTimeMs() - again).toBeLessThan(first / 4);
    expect(smoothComb(0.1)).toMatchObject({ outcome: 'smoothed' });
  });

  it('stops a comb that fills the room of one call', () => {
    solidBin([comb(15, 0.3, 0.15, 32)]);
    expect(smoothComb(0.3)).toEqual({ outcome: 'slow' });
    expect(smoothComb(0.1)).toMatchObject({ outcome: 'smoothed' });
  });

  it('passes on a fault of the cleanup that is not its work limit', async () => {
    solidBin([comb(7, 1.5, 0.75, 9)]);
    const cleanup = await import('@/shared/outlineCleanup');
    const fault = vi.spyOn(cleanup, 'cleanOutline').mockImplementation(() => {
      throw new Error('a fault in the fit');
    });
    try {
      expect(() => smoothComb(0.3)).toThrow('a fault in the fit');
    } finally {
      fault.mockRestore();
    }
    expect(smoothComb(0.3)).toMatchObject({ outcome: 'smoothed' });
  });

  // Many edges to a cell make each measure slow, and few measures still make a fast cleanup.
  it('smooths a comb at a pitch that prints, whose teeth crowd the cells as much', () => {
    solidBin([comb(20, 1.5, 0.75, 22)]);
    expect(smoothComb(0.3)).toMatchObject({ outcome: 'smoothed' });
  });

  // The first search ends a little under the limit, the second would end a little over it.
  it('holds the work limit between a search that ends and one that it stops', () => {
    solidBin([comb(10, 0.3, 0.15, 8)]);
    expect(smoothComb(1)).toEqual({ outcome: 'none' });
    expect(smoothComb(0.3)).toEqual({ outcome: 'slow' });
  });

  // The cells follow the mean edge, so a small island's edges share one: few points fall there.
  it('smooths a large pocket with one small round island', () => {
    const r = 3;
    const h = (4 / 3) * Math.tan(Math.PI / 16) * r;
    const island = Array.from({ length: 8 }, (_, i) => {
      const t = (2 * Math.PI * i) / 8;
      const [tx, ty] = [-Math.sin(t) * h, Math.cos(t) * h];
      return {
        x: 120 + r * Math.cos(t),
        y: 80 + r * Math.sin(t),
        handleIn: { dx: -tx, dy: -ty },
        handleOut: { dx: tx, dy: ty },
        symmetric: true,
      };
    });
    const outline = [
      { x: 20, y: 20 },
      { x: 220, y: 20 },
      { x: 220, y: 140 },
      { x: 20, y: 140 },
    ].map(corner);
    useDesignerStore.getState().setParams({
      ...DEFAULT_BIN_PARAMS,
      width: 6,
      depth: 6,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      cutouts: [
        pocket('w', {
          shape: 'path',
          x: 20,
          y: 20,
          width: 200,
          depth: 120,
          path: outline,
          holes: [island],
        }),
      ],
    } as never);
    expect(
      tool.smooth(params(), { id: 'w', simplify: 0.3 }, CUTOUT_CHANGE_LIMITS.SMOOTH_COST)
    ).toMatchObject({ outcome: 'smoothed' });
  });

  it('refuses a cleanup that reaches under the stacking lip', () => {
    solidBin([]);
    const wall = tool.floor(params()).width;
    solidBin([{ ...traced(disc(wall - 20.3 - 1.5, 60), 0), id: 'u', cutDepth: 30 }]);
    expect(tool.offFloor(params()).ids).toEqual([]);
    expect(smoothAll(['u'], { simplify: 2, curves: true })).toMatchObject({
      kind: 'refused',
      data: { path: 'smooth.1', reason: expect.stringContaining('under the stacking lip') },
    });
  });

  it('refuses the front shape of a subtract group and a shape of an exclude group, which a looser outline makes tighter', () => {
    const member = (id: string, groupOp: 'subtract' | 'exclude', zIndex: number) => ({
      ...traced(disc(60, 60), 0),
      id,
      groupId: 'G',
      groupOp,
      zIndex,
    });
    for (const op of ['subtract', 'exclude'] as const) {
      solidBin([member('back', op, 0), member('front', op, 1)]);
      expect(smoothAll(['front'], { simplify: 1, curves: true })).toMatchObject({
        kind: 'refused',
        data: { path: 'smooth.1', reason: expect.stringContaining(`${op} group`) },
      });
    }
    // The shapes that a subtract group cuts away from only grow its pocket.
    solidBin([member('back', 'subtract', 0), member('front', 'subtract', 1)]);
    expect(tool.smooth(params(), { id: 'back', simplify: 1, curves: true })).toMatchObject({
      outcome: 'smoothed',
    });
  });

  it('runs each cleanup once for the card, the preview and Apply', () => {
    solidBin([]);
    const design = { ...params(), cutouts: [{ ...traced(disc(60, 60), 0), id: 'a' }] };
    const once = tool.smooth(design, { id: 'a', simplify: 0.5, curves: true });
    const again = tool.smooth(design, { id: 'a', simplify: 0.5, curves: true });
    if (once.outcome !== 'smoothed' || again.outcome !== 'smoothed') {
      throw new Error(
        JSON.stringify([once, again].map((step) => ({ ...step, params: undefined })))
      );
    }
    expect((again.params.cutouts as Cutout[])[0].path).toBe(
      (once.params.cutouts as Cutout[])[0].path
    );
  });

  it('refuses a part of a tool set, whose outline comes from the catalog', () => {
    expect(
      tool.smooth(
        {
          ...params(),
          cutouts: [{ ...traced(disc(60, 60), 0), id: 'a', toolSetPart: 'pocket:10' }],
        },
        { id: 'a', simplify: 0.5 }
      )
    ).toEqual({ outcome: 'toolSetPart' });
  });

  it('takes only a path pocket', () => {
    expect(cutoutRules(DESIGN_RULES).smooth(params(), { id: 'b', simplify: 0.5 })).toEqual({
      outcome: 'notPath',
    });
  });

  // The editor's own fit, without the hold, strays inside these outlines, so the gauge can fail.
  it('sees a fit that strays inside', () => {
    let worst = 0;
    for (const [, region] of OUTLINES) {
      const original = traced(region, 30);
      const settings: CleanupSettings = { ...NO_CLEANUP, simplify: 1, straighten: true };
      const plain = cleanOutline(cut(original), settings);
      if (plain) worst = Math.max(worst, inwardDeviation(plain, cut(original)));
    }
    expect(worst).toBeGreaterThan(0.1);
  });

  // Shapes with an inside known in closed form, so the hold is measured without the gauge
  // that the cleanup itself uses. `margin` is how far a point lies outside the shape.
  const R = 25;
  const radius = (p: { x: number; y: number }) =>
    R + 0.3 * Math.sin(40 * Math.atan2(p.y - 60, p.x - 60));
  const slant = (3 * Math.PI) / 180;
  const local = (p: { x: number; y: number }) => ({
    u: (p.x - 60) * Math.cos(slant) + (p.y - 60) * Math.sin(slant),
    v: -(p.x - 60) * Math.sin(slant) + (p.y - 60) * Math.cos(slant),
  });
  const corner3 = (u: number, v: number) => ({
    x: 60 + u * Math.cos(slant) - v * Math.sin(slant),
    y: 60 + u * Math.sin(slant) + v * Math.cos(slant),
  });
  const along = (a: { x: number; y: number }, b: { x: number; y: number }, step: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    return Array.from({ length: n }, (_, k) => ({
      x: a.x + ((b.x - a.x) * k) / n,
      y: a.y + ((b.y - a.y) * k) / n,
    }));
  };
  const ringAlong = (ring: readonly { x: number; y: number }[], step: number) =>
    ring.flatMap((a, i) => along(a, ring[(i + 1) % ring.length], step));
  const ANALYTIC = [
    {
      name: 'a disc with 40 bumps',
      outline: Array.from({ length: 4000 }, (_, i) => {
        const t = (2 * Math.PI * i) / 4000;
        const r = R + 0.3 * Math.sin(40 * t);
        return { x: 60 + r * Math.cos(t), y: 60 + r * Math.sin(t) };
      }),
      holes: [],
      margin: (p: { x: number; y: number }) => Math.hypot(p.x - 60, p.y - 60) - radius(p),
      inner: () => Infinity,
      ops: [{ simplify: 1, curves: true }, { simplify: 0.5 }, { simplify: 0.3, roundInside: 2 }],
    },
    {
      // The island is a disc with 24 bumps: the pocket holds it only while no island grows.
      name: 'a disc with a bumpy island',
      outline: Array.from({ length: 2000 }, (_, i) => {
        const t = (2 * Math.PI * i) / 2000;
        return { x: 60 + R * Math.cos(t), y: 60 + R * Math.sin(t) };
      }),
      holes: [
        Array.from({ length: 2000 }, (_, i) => {
          const t = (2 * Math.PI * i) / 2000;
          const r = 8 + 0.3 * Math.sin(24 * t);
          return { x: 60 + r * Math.cos(t), y: 60 + r * Math.sin(t) };
        }),
      ],
      margin: (p: { x: number; y: number }) => Math.hypot(p.x - 60, p.y - 60) - R,
      inner: (p: { x: number; y: number }) =>
        8 + 0.3 * Math.sin(24 * Math.atan2(p.y - 60, p.x - 60)) - Math.hypot(p.x - 60, p.y - 60),
      ops: [{ simplify: 1, curves: true }, { simplify: 0.5 }, { simplify: 0.3, roundInside: 2 }],
    },
    {
      name: 'a box slanted 3°',
      outline: ringAlong(
        [corner3(-30, -15), corner3(30, -15), corner3(30, 15), corner3(-30, 15)],
        0.1
      ),
      holes: [],
      inner: () => Infinity,
      margin: (p: { x: number; y: number }) => {
        const { u, v } = local(p);
        return Math.max(Math.abs(u) - 30, Math.abs(v) - 15);
      },
      ops: [
        { simplify: 0.5, straighten: true },
        { simplify: 1, curves: true, straighten: true },
      ],
    },
  ];
  /**
   * The margin changes no faster than about 1.1 mm per mm along the outline, so it dips
   * less than this between points this far apart.
   */
  const SPACING_MM = 0.002;
  /** The least margin along an outline, at points 0.002 mm apart, in the original's frame. */
  const leastMargin = (
    ring: readonly PathPoint[],
    margin: (p: { x: number; y: number }) => number,
    back: (p: { x: number; y: number }) => { x: number; y: number } = (p) => p
  ) =>
    ringAlong(flattenPath(ring, 1e-4), SPACING_MM).reduce(
      (least, p) => Math.min(least, margin(back(p))),
      Infinity
    );

  /** The least margin of a cleaned pocket: its outline outside the shape, its islands inside the shape's. */
  const leastOf = (
    cleaned: { readonly path: readonly PathPoint[]; readonly holes: readonly PathPoint[][] },
    shape: (typeof ANALYTIC)[number],
    back?: (p: { x: number; y: number }) => { x: number; y: number }
  ) =>
    Math.min(
      leastMargin(cleaned.path, shape.margin, back),
      ...cleaned.holes.map((ring) => leastMargin(ring, shape.inner, back))
    );

  it.each(ANALYTIC)('cuts inside $name only without the hold', (shape) => {
    const { outline, holes, ops } = shape;
    const worst = Math.min(
      ...ops.map((op) => {
        const plain = cleanOutline({ outline, holes }, { ...NO_CLEANUP, ...op });
        return plain ? leastOf(plain, shape) : Infinity;
      })
    );
    expect(worst).toBeLessThan(-0.1);
  });

  describe.each(ANALYTIC)('on $name', (shape) => {
    const { outline, holes, ops } = shape;
    it.each([0, 30, 90])('never cuts inside the shape, turned %i°', (rotation) => {
      const original = traced({ outline, holes }, rotation);
      const [mx, my] = [original.x + original.width / 2, original.y + original.depth / 2];
      const back = (p: { x: number; y: number }) => {
        const [x, y] = rotateAbout(p.x, p.y, mx, my, -rotation);
        return { x, y };
      };
      for (const op of ops) {
        const step = smoothOf({ outline, holes }, rotation, op);
        if (step.outcome !== 'smoothed') throw new Error(`${JSON.stringify(op)}: ${step.outcome}`);
        const after = curved((step.params.cutouts as Cutout[])[0]);
        expect(leastOf(after, shape, back), JSON.stringify(op)).toBeGreaterThan(-SPACING_MM);
      }
    });
  });

  describe.each(OUTLINES)('on %s', (_name, region) => {
    // A quarter turn keeps straight edges square to the bin, so straighten squares them there too.
    it.each([0, 30, 90])('cuts a pocket that holds the whole original, turned %i°', (rotation) => {
      const original = traced(region, rotation);
      let smoothed = 0;
      for (const op of SETTINGS) {
        const step = smoothOf(region, rotation, op);
        if (step.outcome !== 'smoothed') continue;
        smoothed += 1;
        const after = (step.params.cutouts as Cutout[])[0];
        expect(after.rotation).toBe(rotation);
        expect(inwardDeviation(curved(after), cut(original)), JSON.stringify(op)).toBeLessThan(
          NONE_MM
        );
      }
      expect(smoothed).toBe(SETTINGS.length);
    });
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

  it.each(['fit.1', 'arrange.1'])('takes %s in the same call as the new set', (path) => {
    useDesignerStore
      .getState()
      .setParams({ width: 6, depth: 6, height: 8, cutouts: [], cutoutToolSets: undefined });
    const run = (more: { path: string; value: unknown }[]) =>
      prepareCutoutChanges(
        params(),
        {
          summary: 'Add wrenches',
          set: [
            {
              path: 'toolSet.1',
              value: { family: 'combinationWrench', units: 'metric', sizes: spec.sizes },
            },
            ...more,
          ],
        },
        cutoutRules(DESIGN_RULES)
      );
    const moved = run([{ path, value: {} }]);
    if (moved.kind !== 'preview') throw new Error(JSON.stringify(moved));
    const alone = run([]);
    if (alone.kind !== 'preview') throw new Error(JSON.stringify(alone));
    const rules = cutoutRules(DESIGN_RULES);
    expect(rules.issues(moved.params)).toHaveLength(rules.issues(alone.params).length);
  });

  it('still refuses an arrangement that runs other pockets into each other beside a new set', () => {
    const block = { rotation: 0, cornerRadius: 0, label: '', groupId: null, cutDepth: 5 };
    useDesignerStore.getState().setParams({
      width: 6,
      depth: 6,
      height: 8,
      cutouts: [
        { ...block, id: 'low', shape: 'rectangle', x: 5, y: 5, width: 12, depth: 12 },
        { ...block, id: 'high', shape: 'rectangle', x: 5, y: 30, width: 12, depth: 12 },
      ],
    });
    const wrenches = { family: 'combinationWrench', units: 'metric', sizes: spec.sizes };
    const refused = prepareCutoutChanges(
      params(),
      {
        summary: 'Line up',
        set: [
          { path: 'toolSet.1', value: wrenches },
          { path: 'align.1', value: { ids: ['low', 'high'], mode: 'bottom' } },
        ],
      },
      cutoutRules(DESIGN_RULES)
    );
    expect(refused).toMatchObject({
      kind: 'refused',
      data: { path: 'align.1', reason: expect.stringContaining('run into each other') },
    });
  });

  it('says when the fill keeps its height from the floor', () => {
    const config = useDesignerStore.getState().params.cutoutConfig;
    useDesignerStore.getState().setParams({ cutoutConfig: { ...config, fillReference: 'floor' } });
    expect(
      cutoutRules(DESIGN_RULES).toolSet(params(), spec, { setId: 'S2', partId: () => 'part' })
    ).toMatchObject({ kind: 'grow', fillHeld: true });
  });
});

describe('a pocket from a photo trace, through the editor', () => {
  const hook: [number, number][] = [
    [0, 0],
    [60, 0],
    [60, 20],
    [50, 20],
    [50, 6],
    [0, 6],
  ];
  const add = (value: Record<string, unknown>) =>
    prepareCutoutChanges(
      params(),
      {
        summary: 'Add the hook',
        set: [{ path: 'new.1', value: { shape: 'path', x: 10, y: 12, ...value } }],
      },
      cutoutRules(DESIGN_RULES)
    );
  const added = (value: Record<string, unknown>): Cutout | undefined => {
    const prepared = add(value);
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
    return (prepared.params.cutouts as Cutout[]).at(-1);
  };

  beforeEach(() => {
    useDesignerStore.getState().setParams({
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      cutouts: [],
    } as never);
    keepPhotoOutlines(
      '3f9a2c',
      new Map([['t1', { units: 'mm', long: 60, slack: 0.12, points: hook }]])
    );
  });

  it('starts with the fit of a scanned outline, with room for what the thinning cut off', () => {
    const cutout = added({ trace: '3f9a2c.t1', cutDepth: 10 });
    const scanned = withScanFit(pocket('s', { shape: 'path', width: 60, depth: 20 }), 10);

    expect(scanned.clearance).toBe(SCAN_CLEARANCE_MM);
    // 0.12 mm of the trace can lie outside the points: the clearance goes up to the next 0.05 mm.
    expect(cutout?.clearance).toBe(0.55);
    expect(cutout?.chamferWidth).toBe(scanned.chamferWidth);
    expect(cutout?.chamferWidth).toBeGreaterThan(0);
  });

  it('sizes that room with the outline', () => {
    expect(added({ trace: '3f9a2c.t1', lengthMm: 120, x: 1 })?.clearance).toBe(0.65);
  });

  it('keeps the fit that the model gives', () => {
    expect(added({ trace: '3f9a2c.t1', clearance: 1, chamferWidth: 0 })).toMatchObject({
      clearance: 1,
      chamferWidth: 0,
    });
  });

  it('refuses a traced tool that is longer than the floor, with the room that then holds it', () => {
    const tool = { trace: '3f9a2c.t1', lengthMm: 140 };
    const refused = add(tool);
    if (refused.kind !== 'refused' || refused.data.outcome !== 'refused') throw new Error('fits');
    expect(refused.data.path).toBe('new.1');
    expect(refused.data.room).toEqual([
      { path: 'width', value: 4 },
      { path: 'depth', value: 2 },
    ]);
    useDesignerStore.getState().setParams({ width: 4 });
    expect(add(tool)).toMatchObject({ kind: 'preview' });
  });

  it('gives an outline that the model draws no fit of its own', () => {
    const drawn = added({ points: hook });

    expect(drawn).toMatchObject({ shape: 'path', width: 60, depth: 20 });
    expect(drawn?.clearance).toBeUndefined();
    expect(drawn?.chamferWidth).toBeUndefined();
  });

  it('cuts the outline that the tab keeps, at its size and where the change puts it', () => {
    const cutout = added({ trace: '3f9a2c.t1' });

    expect(cutout).toMatchObject({ shape: 'path', x: 10, y: 12, width: 60, depth: 20 });
    // The editor stores a path in the frame of the floor, with y up as the trace gives it.
    expect(cutout?.path?.map((point) => [point.x, point.y])).toEqual(
      hook.map(([x, y]) => [x + 10, y + 12])
    );
  });

  it('cuts it at the length that the model gives', () => {
    expect(added({ trace: '3f9a2c.t1', lengthMm: 30 })).toMatchObject({
      shape: 'path',
      width: 30,
      depth: 10,
    });
  });

  it('refuses a trace that the tab does not keep', () => {
    expect(add({ trace: '3f9a2c.t2' })).toMatchObject({
      kind: 'refused',
      data: { path: 'new.1', reason: expect.stringContaining('read_photo_outlines') },
    });
  });
});
