import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveCutoutDrop, resolveCutoutSpan } from '@/shared/utils/wallCutoutPosition';
import { renderHook } from '@testing-library/react';
import { useSyncPhysicalUnits } from '@/features/bin-designer/hooks/useSyncPhysicalUnits';
import { compartmentCavityExact } from '@/features/bin-designer/utils/compartmentDimensions';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { cutoutWallHeightMm, maxCutoutTopOffsetMm } from '@/shared/utils/cutoutFill';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { formatProposeDesignChanges, proposeDesignChangesInput } from '@/agent/contract';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import type * as BinDesignChecks from '@/features/bin-designer/utils/binDesignChecks';
import type * as BinDesigner from '@/features/bin-designer';
import { listDesigns, loadDesign, saveDesign, useDesignerStore } from '@/features/bin-designer';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import { loadRegistry, subscribeToRegistry } from '@/features/bin-designer/store/customBinRegistry';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import type { DesignId } from '@/core/types';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import {
  applyDesignCall,
  DESIGN_RULES,
  designOwner,
  prepareDesignCall,
  previewDesignCall,
} from './designerChanges';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import { hostBuilds } from '@/features/bin-designer/utils/buildHost';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { waitForAppliedBuild } from './appliedBuild';
import type * as CollabMode from '@/shared/hooks/useCollabMode';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';

const checks = vi.hoisted(() => ({ fail: false }));
vi.mock('@/features/bin-designer/utils/binDesignChecks', async (importOriginal) => {
  const real = await importOriginal<typeof BinDesignChecks>();
  return {
    ...real,
    checkBinDesignMembers: (...args: Parameters<typeof real.checkBinDesignMembers>) => {
      if (checks.fail) throw new Error('check failed');
      return real.checkBinDesignMembers(...args);
    },
  };
});
const saves = vi.hoisted(() => ({ failName: null as string | null }));
vi.mock('@/features/bin-designer', async (importOriginal) => {
  const real = await importOriginal<typeof BinDesigner>();
  const { err, storageNotSaved } = await import('@/core/result');
  return {
    ...real,
    saveDesign: (...args: Parameters<typeof real.saveDesign>) =>
      args[0].name === saves.failName
        ? Promise.resolve(err(storageNotSaved()))
        : real.saveDesign(...args),
  };
});
const collab = vi.hoisted(() => ({ isCollaborative: false }));
const gate = vi.hoisted(() => ({ saved: true, onSettle: (): void => undefined }));
vi.mock('@/features/bin-designer/hooks/designSaveGate', () => ({
  settleDesignSaves: () => {
    gate.onSettle();
    return Promise.resolve(gate.saved);
  },
}));
vi.mock('@/shared/hooks/useCollabMode', async (importOriginal) => ({
  ...(await importOriginal<typeof CollabMode>()),
  resolveCollabMode: () => ({
    isCollaborative: collab.isCollaborative,
    canEdit: true,
    shareId: null,
  }),
}));

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

let seq = 0;
const call = (set: { path: string; value: unknown }[], extra: object = {}): BrowserCall => ({
  id: `toolu_${++seq}`,
  name: 'propose_design_changes',
  input: { summary: 'Make it wider', target: 'open', set, ...extra },
});

async function prepared(browser: BrowserCall): Promise<PreparedCall> {
  const result = await prepareDesignCall(browser);
  if (result === null) throw new Error('not a design call');
  return result;
}

const tape = { shape: 'circle', x: 10, y: 10, width: 30, depth: 30, cutDepth: 5 };

const linked = (id: string, x: number) =>
  createTestBin({ id: binId(id), x: gridUnits(x), linkedDesignId: designId('d1') });

beforeEach(async () => {
  checks.fail = false;
  saves.failName = null;
  collab.isCollaborative = false;
  gate.saved = true;
  gate.onSettle = () => undefined;
  window.history.replaceState({}, '', '/');
  resetAllStores();
  useHistoryStore.getState().clear();
  localStorage.clear();
  closeDesignerDb();
  await deleteDb('gridfinity-designer-v1');
  useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Screw bin', itemKind: 'bin' });
  useDesignerStore.getState().setParams({ width: 1, depth: 1, height: 3 });
  useDesignerStore.setState({ history: { past: [], future: [] } });
});

describe('prepareDesignCall', () => {
  it('lists the changes and the placed bins that resize with the design', async () => {
    useLayoutStore.setState({
      layout: createTestLayout({ bins: [linked('a', 0), linked('b', 4)] }),
    });
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    expect(card.settled).toBeUndefined();
    expect(card.data).toMatchObject({
      tool: 'design',
      target: 'open',
      designId: 'd1',
      changes: [{ path: 'width', from: 1, to: 2 }],
      plan: { resize: 2, locked: 0, unlink: 0, variantBins: 0, collab: false },
    } satisfies Partial<DesignCallData>);
  });

  it('counts a placed bin with no room for the new size as one that unlinks', async () => {
    useLayoutStore.setState({
      layout: createTestLayout({ bins: [linked('a', 0), linked('b', 1)] }),
    });
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    expect((card.data as DesignCallData).plan).toMatchObject({ resize: 1, unlink: 1 });
  });

  it('refuses a design that is not a bin, and a variant, which its parent sets', async () => {
    useDesignerStore.setState({ itemKind: 'toolRack' });
    expect((await prepared(call([{ path: 'width', value: 2 }]))).settled).toMatchObject({
      outcome: 'refused',
    });
    useDesignerStore.setState({ itemKind: 'bin' });
    const params = useDesignerStore.getState().params;
    const parent = await saveDesign({
      name: 'Parent',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(parent)) throw new Error('no parent');
    const variant = await saveDesign({
      name: 'Variant',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
      variantOf: parent.value.id,
    });
    if (!isOk(variant)) throw new Error('no variant');
    useDesignerStore.setState({ currentDesignId: variant.value.id });
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    expect(card.settled).toMatchObject({ outcome: 'refused', path: null });
    expect(JSON.stringify(card.settled)).toContain('variant');
  });

  it('leans a wall at a draft angle, with the flare the designer derives', async () => {
    const card = await prepared(
      call([
        {
          path: 'overhang',
          value: {
            enabled: true,
            left: 0,
            right: 0,
            front: 0,
            back: 0,
            taper: {
              enabled: true,
              profile: 'draft',
              bandHeight: 0,
              left: 0,
              right: 0,
              front: 0,
              back: 0,
              angleDeg: { left: 0, right: 3, front: 0, back: 0 },
            },
          },
        },
      ])
    );
    expect(card.settled).toBeUndefined();
    const change = (card.data as DesignCallData).changes.find((c) => c.path === 'overhang');
    const to = change?.to as { right?: number; taper?: { right?: number } } | undefined;
    expect(to?.taper?.right).toBeGreaterThan(0);
    expect(to?.right).toBe(to?.taper?.right);
  });

  it('clears the mm sizes that a side keeps, so the open side spans the whole wall', async () => {
    const { walls } = useDesignerStore.getState().params;
    useDesignerStore.getState().setParams({
      walls: { ...walls, front: { ...walls.front, enabled: true, widthMm: 20, depthMm: 10 } },
    });
    const card = await prepared(
      call([
        { path: 'walls.enabled', value: true },
        { path: 'walls.shape', value: 'u-shape' },
        { path: 'walls.front.enabled', value: true },
        { path: 'walls.front.width', value: 100 },
        { path: 'walls.front.depth', value: 100 },
        { path: 'walls.front.widthMm', value: null },
        { path: 'walls.front.depthMm', value: null },
      ])
    );
    expect(card.settled).toBeUndefined();
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'applied',
    });
    const { front } = useDesignerStore.getState().params.walls;
    expect(resolveCutoutSpan(front, 80)).toBe(80);
    expect(resolveCutoutDrop(front, 30)).toBe(30);
  });

  it('opens one side of a bin with the largest U-shaped wall cutout, and Apply cuts that wall alone', async () => {
    const card = await prepared(
      call([
        { path: 'walls.enabled', value: true },
        { path: 'walls.shape', value: 'u-shape' },
        { path: 'walls.front.enabled', value: true },
        { path: 'walls.front.width', value: 100 },
        { path: 'walls.front.depth', value: 100 },
        { path: 'walls.back.enabled', value: false },
        { path: 'walls.left.enabled', value: false },
        { path: 'walls.right.enabled', value: false },
      ])
    );
    expect(card.settled).toBeUndefined();
    const result = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(result).toMatchObject({ outcome: 'applied' });
    const { walls } = useDesignerStore.getState().params;
    expect(walls).toMatchObject({
      enabled: true,
      shape: 'u-shape',
      front: { enabled: true, width: 100, depth: 100 },
    });
    expect([walls.back.enabled, walls.left.enabled, walls.right.enabled]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('answers at once when the design already has the values', async () => {
    expect((await prepared(call([{ path: 'width', value: 1 }]))).settled).toMatchObject({
      outcome: 'refused',
    });
  });
});

describe('applyDesignCall', () => {
  it('writes the changes as one designer step and resizes the linked bins in one layout step', async () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const card = await prepared(
      call([
        { path: 'width', value: 2 },
        { path: 'height', value: 6 },
      ])
    );
    const result = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(result).toEqual({
      outcome: 'applied',
      created: false,
      resized: 1,
      unlinked: 0,
      findings: [],
    });
    expect(useDesignerStore.getState().params).toMatchObject({ width: 2, height: 6 });
    expect(useDesignerStore.getState().history.past).toHaveLength(1);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({
      width: gridUnits(2),
      height: heightUnits(6),
    });

    expect(designOwner.canUndo(card.id)).toBe(true);
    designOwner.undo(card.id);
    expect(useDesignerStore.getState().params).toMatchObject({ width: 1, height: 3 });
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({ width: gridUnits(1) });
    expect(designOwner.canUndo(card.id)).toBe(false);
  });

  it('offers Undo after a Redo when the linked bins followed the design in steps of their own', async () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const mutations = createCqrsMutations(commandBus);
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    await applyDesignCall(card, mutations);
    useDesignerStore.getState().undo();
    mutations.updateBin(binId('a'), { width: gridUnits(1) });
    useDesignerStore.getState().redo();
    mutations.updateBin(binId('a'), { width: gridUnits(2) });
    const steps = useHistoryStore.getState().past.length;
    expect(designOwner.undone?.(card.id)).toBe(false);
    expect(designOwner.canUndo(card.id)).toBe(true);
    designOwner.undo(card.id);
    expect(designOwner.undone?.(card.id)).toBe(true);
    expect(useDesignerStore.getState().params.width).toBe(1);
    expect(useHistoryStore.getState().past).toHaveLength(steps);
  });

  it('offers no Undo after a Redo when a later edit covers a bin that Apply unlinked', async () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const mutations = createCqrsMutations(commandBus);
    const card = await prepared(call([{ path: 'height', value: 15 }]));
    expect(await applyDesignCall(card, mutations)).toMatchObject({ unlinked: 1 });
    useDesignerStore.getState().undo();
    useDesignerStore.getState().redo();
    expect(designOwner.canUndo(card.id)).toBe(true);
    mutations.updateBin(binId('a'), { label: 'By hand' });
    expect(designOwner.canUndo(card.id)).toBe(false);
  });

  it('leaves the linked bins of a live shared layout to the room', async () => {
    collab.isCollaborative = true;
    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    expect((card.data as DesignCallData).plan).toMatchObject({ collab: true });
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      resized: 0,
    });
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({ width: gridUnits(1) });
  });

  it('offers no Undo once another design is open or a later edit is on top', async () => {
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(designOwner.canUndo(card.id)).toBe(true);
    useDesignerStore.getState().setParams({ depth: 2 });
    expect(designOwner.canUndo(card.id)).toBe(false);
    useDesignerStore.getState().undo();
    useDesignerStore.setState({ currentDesignId: 'd2' });
    expect(designOwner.canUndo(card.id)).toBe(false);
  });

  it('refuses when the reader opened another design before Apply', async () => {
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    useDesignerStore.setState({ currentDesignId: 'd2' });
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
    });
    expect(useDesignerStore.getState().params.width).toBe(1);
  });

  it('saves a new design from the defaults with its name', async () => {
    const card = await prepared(
      call([{ path: 'width', value: 3 }], { target: 'new', name: 'Spice tray' })
    );
    expect(card.data).toMatchObject({ target: 'new', name: 'Spice tray', plan: null });
    const made = await applyDesignCall(card, createCqrsMutations(commandBus));
    const opened = new URLSearchParams(window.location.search).get('id');
    expect(window.location.pathname).toBe('/designer');
    expect(opened).toBeTruthy();
    // The answer names the new design, so a layout change can link bins to it.
    expect(made).toEqual({
      outcome: 'applied',
      created: true,
      designId: opened,
      resized: 0,
      unlinked: 0,
      findings: [],
    });
    expect(formatProposeDesignChanges(made, 'Spice tray')).toContain(
      `with the id ${JSON.stringify(opened)}`
    );
  });
});

describe('a tool set that the bin is too small for', () => {
  const SOLID = { path: 'style', value: 'solid' };
  const hexKeys = {
    path: 'toolSet.1',
    value: {
      family: 'hexKey',
      units: 'metric',
      sizes: ['1.5', '2', '2.5', '3', '4', '5', '6', '8', '10'],
    },
  };
  const params = () => useDesignerStore.getState().params;
  const apply = (card: PreparedCall) => applyDesignCall(card, createCqrsMutations(commandBus));
  const rowsOf = (card: PreparedCall) => (card.data as DesignCallData).changes;

  beforeEach(() => {
    useDesignerStore.getState().setParams({ ...DEFAULT_BIN_PARAMS, width: 2, depth: 1, height: 6 });
    useDesignerStore.setState({ history: { past: [], future: [] } });
  });

  it('shows the bigger bin with the pockets, and one Undo takes both back', async () => {
    const card = await prepared(call([SOLID], { pockets: [hexKeys] }));
    expect(card.settled).toBeUndefined();
    expect(rowsOf(card)).toContainEqual({ path: 'width', from: 2, to: 4 });
    expect(rowsOf(card)).toContainEqual({ path: 'depth', from: 1, to: 3 });

    previewDesignCall(card);
    expect(useDesignPreviewStore.getState().session?.params).toMatchObject({ width: 4, depth: 3 });

    const result = await apply(card);
    expect(result).toMatchObject({
      outcome: 'applied',
      grown: { from: { width: 2, depth: 1, height: 6 }, to: { width: 4, depth: 3, height: 6 } },
    });
    expect(result).not.toHaveProperty('alsoChanged');
    expect(formatProposeDesignChanges(result, 'Add hex keys')).toContain(
      'from 2 x 1 to 4 x 3 grid units'
    );
    expect(params()).toMatchObject({ width: 4, depth: 3, style: 'solid' });
    expect(params().cutouts.length).toBeGreaterThanOrEqual(9);
    expect(useDesignerStore.getState().history.past).toHaveLength(1);

    designOwner.undo(card.id);
    expect(params()).toMatchObject({ width: 2, depth: 1, style: 'standard', cutouts: [] });
  });

  it('makes a new design that holds the set', async () => {
    const card = await prepared(
      call([SOLID, { path: 'height', value: 6 }], {
        target: 'new',
        name: 'Hex keys',
        pockets: [hexKeys],
      })
    );
    expect(card.settled).toBeUndefined();
    const result = await apply(card);
    expect(result).toMatchObject({
      outcome: 'applied',
      created: true,
      grown: { to: { width: 4, depth: 3 } },
    });
    const id = new URLSearchParams(window.location.search).get('id');
    const made = await loadDesign(designId(id ?? ''));
    expect(isOk(made) && made.value.params).toMatchObject({ width: 4, depth: 3 });
    expect(params()).toMatchObject({ width: 2, depth: 1 });
  });

  it('names the growth when the new design goes into the open one', async () => {
    const card = await prepared(
      call([SOLID, { path: 'height', value: 6 }], {
        target: 'new',
        name: 'Hex keys',
        pockets: [hexKeys],
      })
    );
    expect((card.data as DesignCallData).into).toBeDefined();
    expect(await apply({ ...card, alternative: true })).toMatchObject({
      outcome: 'applied',
      replaced: true,
      grown: { to: { width: 4, depth: 3 } },
    });
    expect(params()).toMatchObject({ width: 4, depth: 3 });
  });

  it('raises a bin that is too low, with a fill held from the floor', async () => {
    useDesignerStore.getState().setParams({
      width: 5,
      depth: 4,
      height: 2,
      style: 'solid',
      base: { ...params().base, solid: true },
    });
    useDesignerStore.getState().updateCutoutConfig({ fillReference: 'floor', topOffset: 0 });
    const card = await prepared(call([SOLID], { pockets: [hexKeys] }));
    const height = rowsOf(card).find(({ path }) => path === 'height')?.to;
    expect(height).toBeGreaterThan(2);
    const result = await apply(card);
    expect(result).toMatchObject({ outcome: 'applied', grown: { to: { height } } });
    expect(params()).toMatchObject({ width: 5, depth: 4, height });
    expect(params().cutoutConfig.topOffset).toBe(0);
  });

  it.each([
    ['width', 3],
    ['depth', 2],
    ['height', 2],
  ])('refuses the set when the call itself sets a %s that is too small', async (path, value) => {
    const card = await prepared(call([SOLID, { path, value }], { pockets: [hexKeys] }));
    expect(card.settled).toMatchObject({
      outcome: 'refused',
      path: 'pockets.toolSet.1',
      reason: expect.stringContaining('The set needs a bin'),
    });
  });

  it('refuses one pocket past the floor, which is no tool set', async () => {
    const past = { path: 'new.1', value: { ...tape, width: 100, depth: 100 } };
    const card = await prepared(call([SOLID], { pockets: [past] }));
    expect(card.settled).toMatchObject({
      outcome: 'refused',
      path: 'pockets.new.1',
      reason: expect.stringContaining('this tool does not resize the bin'),
    });
  });

  it('refuses at Apply when the design changed since the card showed its size', async () => {
    const card = await prepared(call([SOLID], { pockets: [hexKeys] }));
    useDesignerStore.getState().setParams({ width: 6, depth: 5 });
    const before = params();
    expect(await apply(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('size'),
    });
    expect(params()).toBe(before);
  });

  it.each([
    ['cutoutConfig.topOffset', 3],
    [
      'cutoutConfig',
      { ...DEFAULT_BIN_PARAMS.cutoutConfig, topOffset: 3, fillReference: 'floor' as const },
    ],
  ])('keeps the fill that the call sets at %s when the bin gets taller', async (path, value) => {
    useDesignerStore.getState().setParams({
      width: 5,
      depth: 4,
      height: 2,
      style: 'solid',
      base: { ...params().base, solid: true },
    });
    useDesignerStore.getState().updateCutoutConfig({ fillReference: 'floor', topOffset: 0 });
    const card = await prepared(call([SOLID, { path, value }], { pockets: [hexKeys] }));
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied' });
    expect(params().height).toBeGreaterThan(2);
    expect(params().cutoutConfig.topOffset).toBe(3);
  });

  it('widens the bin when only its height changed since the card', async () => {
    const card = await prepared(call([SOLID], { pockets: [hexKeys] }));
    useDesignerStore.getState().setParams({ height: 7 });
    expect(await apply(card)).toMatchObject({
      outcome: 'applied',
      grown: { from: { width: 2, depth: 1, height: 7 }, to: { width: 4, depth: 3, height: 7 } },
    });
    expect(params()).toMatchObject({ width: 4, depth: 3, height: 7 });
  });

  it('refuses at Apply when the bin now needs more height than the card showed', async () => {
    const card = await prepared(call([SOLID], { pockets: [hexKeys] }));
    useDesignerStore.getState().setParams({ height: 2 });
    const before = params();
    expect(await apply(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('needs another bin size than the card showed'),
    });
    expect(params()).toBe(before);
  });

  it.each([
    ['holds the set', 'bin' as const],
    ['is not a bin', 'toolRack' as const],
  ])('names the other design at Apply when the open one %s', async (_name, itemKind) => {
    const card = await prepared(call([SOLID], { pockets: [hexKeys] }));
    useDesignerStore.getState().setParams({ width: 5, depth: 4 });
    useDesignerStore.setState({ currentDesignId: 'd2', itemKind });
    expect(await apply(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('opened another design'),
    });
  });

  it('names no bigger size at Apply when the card showed none', async () => {
    useDesignerStore.getState().setParams({ width: 4, depth: 3 });
    const card = await prepared(call([SOLID], { pockets: [hexKeys] }));
    expect(card.data).not.toHaveProperty('grown');
    useDesignerStore.getState().setParams({ width: 2, depth: 1 });
    const before = params();
    expect(await apply(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('needs another bin size than the card showed'),
    });
    expect(params()).toBe(before);
  });

  it('names no growth for a bin that holds the set already', async () => {
    useDesignerStore.getState().setParams({ width: 4, depth: 3 });
    const card = await prepared(call([SOLID], { pockets: [hexKeys] }));
    const result = await apply(card);
    expect(result).toMatchObject({ outcome: 'applied' });
    expect(result).not.toHaveProperty('grown');
  });
});

describe('the settings that an Apply moved beside the asked ones', () => {
  const initial = useDesignerStore.getState();
  const solid = { path: 'base.solid', value: true };
  const lost = [
    { path: 'compartments.cols', from: 3, to: 1 },
    { path: 'compartments.rows', from: 6, to: 1 },
    { path: 'scoop.enabled', from: true, to: false },
    { path: 'label.enabled', from: true, to: false },
  ];
  const applySet = async (
    set: { path: string; value: unknown }[],
    extra: object = {},
    into: Pick<PreparedCall, 'alternative'> = {}
  ) => {
    const card = await prepared(call(set, extra));
    const result = await applyDesignCall({ ...card, ...into }, createCqrsMutations(commandBus));
    if (result.outcome !== 'applied') throw new Error(JSON.stringify(result));
    return result;
  };

  beforeEach(() => {
    useDesignerStore.getState().setParams({
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 6,
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 3,
        rows: 6,
        cells: Array.from({ length: 18 }, (_, index) => index),
      },
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
    });
  });

  afterEach(() => {
    useDesignerStore.setState(initial, true);
  });

  it.each(['solid', 'slotted'])('lists what the style %s turns off', async (value) => {
    const { alsoChanged, moreChanged } = await applySet([{ path: 'style', value }]);
    const byPath = (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path);
    expect([...(alsoChanged ?? [])].sort(byPath)).toEqual([...lost].sort(byPath));
    expect(moreChanged).toBeUndefined();
  });

  it('lists nothing for a change that moves nothing else', async () => {
    expect(await applySet([{ path: 'height', value: 5 }])).not.toHaveProperty('alsoChanged');
  });

  it('lists merges that a new grid drops, but not the merges that the call makes', async () => {
    const merges = {
      compartmentMerges: [{ firstColumn: 1, lastColumn: 2, firstRow: 1, lastRow: 1 }],
    };
    expect(await applySet([], merges)).not.toHaveProperty('alsoChanged');
    const { alsoChanged } = await applySet([{ path: 'compartments.cols', value: 2 }]);
    expect(alsoChanged).toEqual([{ path: 'compartments.merged' }]);
  });

  it('gives no list for a new design, a copy, or a new design put into the open one', async () => {
    const input = { summary: 'Fill', target: 'new', name: 'Block', set: [solid] };
    expect(prepareDesignChanges(null, input, DESIGN_RULES)).toMatchObject({
      moved: [{ path: 'style', from: 'standard', to: 'solid' }],
    });
    const copy = await applySet([solid], { target: 'copy', name: 'Block' });
    const fresh = await applySet([solid], { target: 'new', name: 'Block' });
    const replaced = await applySet(
      [solid],
      { target: 'new', name: 'Block' },
      { alternative: true }
    );
    expect([copy.copy, fresh.created, replaced.replaced]).toEqual([true, true, true]);
    for (const result of [copy, fresh, replaced]) {
      expect(result).not.toHaveProperty('alsoChanged');
    }
  });
});

describe('a Stop during Apply', () => {
  it('changes nothing when it comes before the write', async () => {
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    const before = useDesignerStore.getState().params;
    const mutations = createCqrsMutations(commandBus);
    await expect(applyDesignCall(card, mutations, true, AbortSignal.abort())).rejects.toThrow();
    expect(useDesignerStore.getState().params).toBe(before);
  });

  it('makes no design when it comes while the open edits save', async () => {
    window.history.pushState({}, '', '/');
    const card = await prepared(
      call([{ path: 'width', value: 3 }], { target: 'new', name: 'Spice tray' })
    );
    const saved = async (): Promise<number> => {
      const designs = await listDesigns();
      return isOk(designs) ? designs.value.length : -1;
    };
    const before = await saved();
    const stop = new AbortController();
    gate.onSettle = () => stop.abort();
    const mutations = createCqrsMutations(commandBus);
    await expect(applyDesignCall(card, mutations, true, stop.signal)).rejects.toThrow();
    expect(await saved()).toBe(before);
    expect(window.location.pathname).toBe('/');
  });
});

describe('the build that the result of Apply waits for', () => {
  const live = new AbortController().signal;
  let unhost: () => void = () => undefined;
  beforeEach(() => {
    unhost = hostBuilds();
  });
  afterEach(() => {
    unhost();
  });

  it('is the build of the written design, or of the new design once it opens', async () => {
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    await applyDesignCall(card, createCqrsMutations(commandBus), true);
    const { generation } = useDesignerStore.getState();
    useDesignerStore.setState({
      generation: { ...generation, status: 'complete', builtEpoch: generation.epoch },
    });
    await expect(waitForAppliedBuild(card.id, live)).resolves.toMatchObject({ state: 'built' });

    const fresh = await prepared(
      call([{ path: 'width', value: 3 }], { target: 'new', name: 'Tray' })
    );
    await applyDesignCall(fresh, createCqrsMutations(commandBus), true);
    // Nothing opens the new design in this test, so it never builds.
    await expect(waitForAppliedBuild(fresh.id, live, 20)).resolves.toMatchObject({
      state: 'unopened',
    });
  });

  it('is nothing for an Apply that refused, or that no chat waits on', async () => {
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    useDesignerStore.setState({ currentDesignId: 'd2' });
    await applyDesignCall(card, createCqrsMutations(commandBus), true);
    await expect(waitForAppliedBuild(card.id, live)).resolves.toBeUndefined();

    useDesignerStore.setState({ currentDesignId: null });
    const reviewed = await prepared(call([{ path: 'width', value: 3 }]));
    await expect(applyDesignCall(reviewed, createCqrsMutations(commandBus))).resolves.toMatchObject(
      {
        outcome: 'applied',
      }
    );
    await expect(waitForAppliedBuild(reviewed.id, live)).resolves.toBeUndefined();
  });
});

describe('more designs in one card', () => {
  const size = (width: number, depth: number) => [
    { path: 'width', value: width },
    { path: 'depth', value: depth },
    { path: 'height', value: 6 },
  ];
  const sizeChanges = (width: number, depth: number) => [
    { path: 'width', to: width },
    { path: 'depth', to: depth },
    { path: 'height', to: 6 },
  ];
  const trays = (): BrowserCall =>
    call(size(1, 1), {
      target: 'new',
      name: 'Tray 1x1',
      more: [
        { name: 'Tray 3x1', set: size(3, 1) },
        { name: 'Tray 3x4', set: size(3, 4) },
      ],
    });

  it('lists each design on the card, makes them in order, and opens the first', async () => {
    const card = await prepared(trays());
    expect(card.settled).toBeUndefined();
    expect(card.data).toMatchObject({
      target: 'new',
      name: 'Tray 1x1',
      changes: sizeChanges(1, 1),
      more: [
        { name: 'Tray 3x1', changes: sizeChanges(3, 1) },
        { name: 'Tray 3x4', changes: sizeChanges(3, 4) },
      ],
    });
    const made = await applyDesignCall(card, createCqrsMutations(commandBus));
    if (made.outcome !== 'applied' || made.designIds === undefined) throw new Error('not made');
    expect(made.designIds).toHaveLength(3);
    expect(made.designId).toBe(made.designIds[0]);
    expect(new URLSearchParams(window.location.search).get('id')).toBe(made.designIds[0]);
    const loaded = await Promise.all(made.designIds.map((id) => loadDesign(designId(id))));
    expect(
      loaded.map((result) => {
        if (!isOk(result)) throw new Error('not loaded');
        const { name, params } = result.value;
        return [name, params?.width, params?.depth, params?.height];
      })
    ).toEqual([
      ['Tray 1x1', 1, 1, 6],
      ['Tray 3x1', 3, 1, 6],
      ['Tray 3x4', 3, 4, 6],
    ]);
    const text = formatProposeDesignChanges(made, 'Trays');
    for (const id of made.designIds) expect(text).toContain(JSON.stringify(id));
    expect(text).toContain('propose_changes');
    expect(
      made.designIds.map((id) => {
        const entry = loadRegistry().find((ref) => ref.id === id);
        return [entry?.name, entry?.width, entry?.depth, entry?.height];
      })
    ).toEqual([
      ['Tray 1x1', 1, 1, 6],
      ['Tray 3x1', 3, 1, 6],
      ['Tray 3x4', 3, 4, 6],
    ]);
  });

  it('makes all of them when Stop comes after the first, so no card is half applied', async () => {
    const card = await prepared(trays());
    const stop = new AbortController();
    const unsubscribe = subscribeToRegistry(() => stop.abort());
    const made = await applyDesignCall(
      card,
      createCqrsMutations(commandBus),
      true,
      stop.signal
    ).finally(unsubscribe);
    expect(stop.signal.aborted).toBe(true);
    expect(made).toMatchObject({ outcome: 'applied', designIds: { length: 3 } });
  });

  it('refuses the card when one design is refused, naming its place', async () => {
    const card = await prepared(
      call([{ path: 'height', value: 6 }], {
        target: 'new',
        name: 'Tray',
        more: [
          { name: 'Tray 2', set: [{ path: 'width', value: 2 }] },
          { name: 'Tray 3', set: [{ path: 'cutouts', value: [] }] },
        ],
      })
    );
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'more.1.set.0' });
  });

  it('refuses more with target open', async () => {
    const card = await prepared(
      call([{ path: 'width', value: 2 }], {
        more: [{ name: 'Tray 2', set: [{ path: 'width', value: 3 }] }],
      })
    );
    expect(card.settled).toMatchObject({ outcome: 'refused' });
    expect(useDesignerStore.getState().params.width).toBe(1);
  });

  it('names the designs that it made when a later save fails', async () => {
    const card = await prepared(trays());
    saves.failName = 'Tray 3x4';
    const made = await applyDesignCall(card, createCqrsMutations(commandBus));
    if (made.outcome !== 'refused') throw new Error('not refused');
    expect(made.made?.map((design) => design.name)).toEqual(['Tray 1x1', 'Tray 3x1']);
    for (const design of made.made ?? []) {
      expect(isOk(await loadDesign(designId(design.designId)))).toBe(true);
      expect(loadRegistry().some((ref) => ref.id === design.designId)).toBe(true);
    }
    const text = formatProposeDesignChanges(made, 'Trays');
    expect(text).toContain('Tray 3x1');
    expect(text).toContain(JSON.stringify(made.made?.[1]?.designId));
    expect(text).not.toContain('Nothing changed');
  });
});

describe('a copy of the open design', () => {
  const initial = useDesignerStore.getState();
  afterEach(() => {
    useDesignerStore.setState(initial, true);
  });

  async function openViceGrips(): Promise<DesignId> {
    const params = useDesignerStore.getState().params;
    const pocket = { rotation: 0, cornerRadius: 0, label: '', groupId: null, cutDepth: 5 };
    useDesignerStore.getState().setParams({
      width: 5,
      depth: 5,
      height: 8,
      style: 'solid',
      base: { ...params.base, solid: true },
      cutouts: [{ ...pocket, id: 'p1', shape: 'rectangle', x: 5, y: 5, width: 20, depth: 10 }],
    });
    const saved = await saveDesign({
      name: 'Vice Grips',
      params: useDesignerStore.getState().params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(saved)) throw new Error('not saved');
    useDesignerStore.setState({
      currentDesignId: saved.value.id,
      designName: 'Vice Grips',
      history: { past: [], future: [] },
    });
    return saved.value.id;
  }
  const copy = (set: { path: string; value: unknown }[], extra: object = {}) =>
    call(set, { target: 'copy', name: 'Vice Grips 6', ...extra });

  it('makes the copy from the open design, opens it, and leaves the original and its bins as they are', async () => {
    const original = await openViceGrips();
    const before = useDesignerStore.getState().params;
    const bins = [0, 6].map((x) =>
      createTestBin({ id: binId(`b${x}`), x: gridUnits(x), linkedDesignId: designId(original) })
    );
    useLayoutStore.setState({ layout: createTestLayout({ bins }) });
    const card = await prepared(copy([{ path: 'width', value: 6 }]));
    expect(card.settled).toBeUndefined();
    expect(card.data).toMatchObject({
      target: 'copy',
      name: 'Vice Grips 6',
      source: 'Vice Grips',
      plan: null,
      changes: [{ path: 'width', from: 5, to: 6 }],
    });
    const made = await applyDesignCall(card, createCqrsMutations(commandBus));
    const opened = new URLSearchParams(window.location.search).get('id');
    expect(made).toMatchObject({ outcome: 'applied', created: true, copy: true, designId: opened });
    expect(opened).not.toBe(original);
    expect(formatProposeDesignChanges(made, 'Copy')).toContain(
      `copy of the open design, with the id ${JSON.stringify(opened)}`
    );
    const loadedCopy = await loadDesign(designId(opened ?? ''));
    const loadedOriginal = await loadDesign(original);
    if (!isOk(loadedCopy) || !isOk(loadedOriginal)) throw new Error('not loaded');
    expect(loadedCopy.value.name).toBe('Vice Grips 6');
    expect(loadedCopy.value.params).toEqual({ ...before, width: 6 });
    expect(loadedOriginal.value.params).toEqual(before);
    expect(useDesignerStore.getState().params).toBe(before);
    expect(useLayoutStore.getState().layout.bins.map((bin) => bin.linkedDesignId)).toEqual([
      original,
      original,
    ]);
  });

  it('copies the design as it is when set is empty, with a new id and name only', async () => {
    const original = await openViceGrips();
    const before = useDesignerStore.getState().params;
    const card = await prepared(copy([]));
    expect(card.settled).toBeUndefined();
    const made = await applyDesignCall(card, createCqrsMutations(commandBus));
    if (made.outcome !== 'applied' || made.designId === undefined) throw new Error('no copy');
    const loaded = await loadDesign(designId(made.designId));
    if (!isOk(loaded)) throw new Error('not loaded');
    expect(made.designId).not.toBe(original);
    expect(loaded.value.name).toBe('Vice Grips 6');
    expect(loaded.value.params).toEqual(before);
  });

  it('refuses with no bin design open, and a variant, naming its parent', async () => {
    useDesignerStore.setState({ itemKind: 'toolRack' });
    expect((await prepared(copy([{ path: 'width', value: 2 }]))).settled).toMatchObject({
      outcome: 'refused',
    });
    useDesignerStore.setState({ itemKind: 'bin' });
    const parent = await openViceGrips();
    const variant = await saveDesign({
      name: 'Variant',
      params: useDesignerStore.getState().params,
      thumbnail: null,
      exportFileNameConfig: null,
      variantOf: parent,
    });
    if (!isOk(variant)) throw new Error('no variant');
    useDesignerStore.setState({ currentDesignId: variant.value.id });
    const card = await prepared(copy([{ path: 'width', value: 2 }]));
    expect(card.settled).toMatchObject({ outcome: 'refused', path: null });
    expect(JSON.stringify(card.settled)).toContain('Open the parent design');
  });

  it('refuses at Apply when the reader opened another design', async () => {
    await openViceGrips();
    const card = await prepared(copy([{ path: 'width', value: 6 }]));
    useDesignerStore.setState({ currentDesignId: 'd2' });
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
    });
  });

  it('carries the tags, credit and export naming of the original, but not its published id', async () => {
    const original = await openViceGrips();
    const stored = await loadDesign(original);
    if (!isOk(stored)) throw new Error('not loaded');
    const lineage = {
      parentId: 'c1',
      rootId: 'c0',
      parentName: 'Pliers',
      parentAuthorName: 'Ada',
      rootAuthorName: 'Grace',
    };
    const exportFileNameConfig = { style: 'custom' as const, customName: 'grips' };
    await saveDesign({
      ...stored.value,
      tags: ['tools'],
      lineage,
      exportFileNameConfig,
      publishedId: 'pub1',
    });
    const card = await prepared(copy([{ path: 'width', value: 6 }]));
    const made = await applyDesignCall(card, createCqrsMutations(commandBus));
    if (made.outcome !== 'applied' || made.designId === undefined) throw new Error('no copy');
    const loaded = await loadDesign(designId(made.designId));
    if (!isOk(loaded)) throw new Error('not loaded');
    expect(loaded.value).toMatchObject({ tags: ['tools'], lineage, exportFileNameConfig });
    expect(loaded.value.publishedId).toBeUndefined();
  });

  it('does not open the copy when the reader opened another design while it saved', async () => {
    await openViceGrips();
    window.history.pushState({}, '', '/designer');
    const card = await prepared(copy([{ path: 'width', value: 6 }]));
    gate.onSettle = () => useDesignerStore.setState({ currentDesignId: 'd2' });
    const made = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(made).toMatchObject({ outcome: 'refused' });
    expect(window.location.search).toBe('');
  });

  it('does not open the copy when the reader left the designer while it saved', async () => {
    await openViceGrips();
    window.history.pushState({}, '', '/designer');
    const card = await prepared(copy([{ path: 'width', value: 6 }]));
    gate.onSettle = () => window.history.pushState({}, '', '/');
    const made = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(made).toMatchObject({ outcome: 'refused' });
    expect(window.location.pathname).toBe('/');
  });
});

describe('the checks of a design change', () => {
  const smallBed = (): void =>
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, printBedSize: mm(180), printBedDepth: mm(180) },
    }));
  const split = (added: boolean) => expect.objectContaining({ code: 'needsSplit', added });

  it('checks the proposed design on the open layout bed, and marks what the live design lacks', async () => {
    smallBed();
    const card = await prepared(
      call([
        { path: 'width', value: 5 },
        { path: 'depth', value: 5 },
      ])
    );
    expect((card.data as DesignCallData).findings).toEqual([split(true)]);
    const applied = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(applied).toMatchObject({ outcome: 'applied', findings: [split(true)] });
  });

  it('does not mark a finding that the live design has already', async () => {
    smallBed();
    useDesignerStore.getState().setParams({ width: 5, depth: 5 });
    const card = await prepared(call([{ path: 'height', value: 6 }]));
    expect((card.data as DesignCallData).findings).toEqual([split(false)]);
    const applied = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(applied).toMatchObject({ findings: [split(false)] });
  });

  it('marks each finding of a new design as added', async () => {
    smallBed();
    useDesignerStore.getState().setParams({ width: 5, depth: 5 });
    const card = await prepared(
      call(
        [
          { path: 'width', value: 5 },
          { path: 'depth', value: 5 },
        ],
        { target: 'new', name: 'Big tray' }
      )
    );
    expect((card.data as DesignCallData).findings).toEqual([split(true)]);
    const made = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(made).toMatchObject({ created: true, findings: [split(true)] });
  });

  const twoRaised = (height: number, floorRaises: (number | null)[]): void => {
    const { params, setParams } = useDesignerStore.getState();
    setParams({
      width: 2,
      height,
      compartments: { ...params.compartments, cols: 2, rows: 1, cells: [0, 1], floorRaises },
    });
  };
  const cutShort = (added: boolean) => ({
    code: 'floorRaiseCutShort',
    severity: 'warning',
    count: 1,
    mm: 4.7,
    added,
  });
  const storedRaises = () => useDesignerStore.getState().params.compartments.floorRaises;

  it('names a floor raise that the build lowers', async () => {
    twoRaised(3, []);
    const card = await prepared(call([{ path: 'compartments.floorRaises', value: [15, null] }]));
    expect((card.data as DesignCallData).findings).toEqual([cutShort(true)]);
    const applied = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(applied).toMatchObject({ outcome: 'applied', findings: [cutShort(true)] });
    expect(storedRaises()).toEqual([15, null]);

    const taller = await prepared(call([{ path: 'height', value: 6 }]));
    expect((taller.data as DesignCallData).findings).toEqual([]);
  });

  it('names a raise that a lower bin cuts', async () => {
    twoRaised(6, [15, null]);
    const card = await prepared(call([{ path: 'height', value: 3 }]));
    expect((card.data as DesignCallData).findings).toEqual([cutShort(true)]);
    const applied = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(applied).toMatchObject({ outcome: 'applied', findings: [cutShort(true)] });
    expect(storedRaises()).toEqual([15, null]);
  });

  it('does not mark a raise that was too high before the change', async () => {
    twoRaised(3, [15, null]);
    const card = await prepared(call([{ path: 'depth', value: 2 }]));
    expect((card.data as DesignCallData).findings).toEqual([cutShort(false)]);
  });

  it('does not mark a raise from before when a merge renumbers its compartment', async () => {
    const { params, setParams } = useDesignerStore.getState();
    const grid = { cols: 3, rows: 1, cells: [0, 1, 2], floorRaises: [null, null, 15] };
    setParams({ width: 2, compartments: { ...params.compartments, ...grid } });
    const merge = { firstColumn: 1, lastColumn: 2, firstRow: 1, lastRow: 1 };
    const card = await prepared(call([], { compartmentMerges: [merge] }));
    expect((card.data as DesignCallData).findings).toEqual([cutShort(false)]);
    await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(storedRaises()).toEqual([null, 15]);
  });

  it('gives checksFailed, never an empty list, when the checks throw', async () => {
    checks.fail = true;
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    expect(card.data).toMatchObject({ checksFailed: true });
    expect(card.data).not.toHaveProperty('findings');
    const applied = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(applied).toMatchObject({ outcome: 'applied', checksFailed: true });
    expect(applied).not.toHaveProperty('findings');
  });
});

describe('the design that Apply stores', () => {
  it('is the design that the card and the preview show, with what the migration moves', async () => {
    const card = await prepared(call([{ path: 'base.solid', value: true }]));
    expect((card.data as DesignCallData).changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'style', to: 'solid' })])
    );
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'applied',
    });
    expect(useDesignerStore.getState().params).toMatchObject({
      style: 'solid',
      base: { solid: true },
    });
  });

  it('keeps a fill that the change names on a fill held from the floor, as the card shows it', async () => {
    const config = useDesignerStore.getState().params.cutoutConfig;
    useDesignerStore
      .getState()
      .setParams({ cutoutConfig: { ...config, fillReference: 'floor', topOffset: 5 } });
    const alone = await prepared(call([{ path: 'cutoutConfig.topOffset', value: 3 }]));
    expect(await applyDesignCall(alone, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'applied',
    });
    expect(useDesignerStore.getState().params.cutoutConfig.topOffset).toBe(3);

    const raised = await prepared(
      call([
        { path: 'height', value: 5 },
        { path: 'cutoutConfig.topOffset', value: 3 },
      ])
    );
    expect(await applyDesignCall(raised, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'applied',
    });
    expect(useDesignerStore.getState().params).toMatchObject({
      height: 5,
      cutoutConfig: { fillReference: 'floor', topOffset: 3 },
    });
  });

  it('writes no named fill when a sync during the write moves the wall from the card', async () => {
    // A design with units that are not the layout's, and a sync that puts the layout's back
    // during setParams, as the DesignerPage does.
    const config = useDesignerStore.getState().params.cutoutConfig;
    useDesignerStore.getState().setParams({
      heightUnitMm: 25,
      cutoutConfig: { ...config, fillReference: 'floor', topOffset: 5 },
    });
    const card = await prepared(
      call([
        { path: 'height', value: 4 },
        { path: 'cutoutConfig.topOffset', value: 50 },
      ])
    );
    const stop = useDesignerStore.subscribe((state) => {
      if (state.params.heightUnitMm !== 7)
        useDesignerStore.setState({ params: { ...state.params, heightUnitMm: 7 } });
    });
    try {
      await applyDesignCall(card, createCqrsMutations(commandBus));
    } finally {
      stop();
    }
    const params = useDesignerStore.getState().params;
    expect(params.heightUnitMm).toBe(7);
    expect(params.cutoutConfig.topOffset).toBeLessThanOrEqual(
      maxCutoutTopOffsetMm(cutoutWallHeightMm(params))
    );
  });

  it('refuses a new height unit with a rim fill past the old wall before the preview, with the units mounted', async () => {
    renderHook(() => useSyncPhysicalUnits());
    const config = useDesignerStore.getState().params.cutoutConfig;
    useDesignerStore
      .getState()
      .setParams({ cutoutConfig: { ...config, fillReference: 'floor', topOffset: 5 } });
    const before = useDesignerStore.getState().params;
    const card = await prepared(
      call([
        { path: 'heightUnitMm', value: 25 },
        { path: 'cutoutConfig.fillReference', value: 'rim' },
        { path: 'cutoutConfig.topOffset', value: 50 },
      ])
    );
    expect(card.data).toBeNull();
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'heightUnitMm' });
    expect(useDesignerStore.getState().params).toBe(before);
  });

  it('names the tools that set the low-profile base, which the panel has', async () => {
    const card = await prepared(call([{ path: 'base.lowProfile', value: true }]));
    expect(card.settled).toMatchObject({
      outcome: 'refused',
      path: 'base.lowProfile',
      reason: expect.stringMatching(/propose_changes .*propose_baseplate_changes /),
    });
  });

  it('refuses, with no undo step, a change that the reader made by hand while the card waited', async () => {
    const card = await prepared(call([{ path: 'height', value: 9 }]));
    useDesignerStore.getState().setParams({ height: 9 });
    const steps = useDesignerStore.getState().history.past.length;
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
    });
    expect(useDesignerStore.getState().history.past).toHaveLength(steps);
  });

  it('makes no new design when the edits to the open design did not save', async () => {
    gate.saved = false;
    const card = await prepared(
      call([{ path: 'width', value: 3 }], { target: 'new', name: 'Spice tray' })
    );
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
    });
    expect(window.location.search).not.toContain('Spice');
  });
});

describe('the linked bins at Apply', () => {
  it.each([
    { set: [{ path: 'height', value: 5 }], size: { width: 1, depth: 3, height: 5 } },
    { set: [{ path: 'width', value: 4 }], size: { width: 1, depth: 4, height: 3 } },
  ])('keeps a turned bin turned when the design gets $set.0.path', async ({ set, size }) => {
    useDesignerStore.getState().setParams({ width: 3, depth: 1, height: 3 });
    const turned = { width: gridUnits(1), depth: gridUnits(3) };
    // The bin beside it leaves no room for the size the other way round.
    const beside = createTestBin({ id: binId('b'), x: gridUnits(1), ...turned });
    useLayoutStore.setState({
      layout: createTestLayout({ bins: [{ ...linked('a', 0), ...turned }, beside] }),
    });
    const card = await prepared(call(set));
    expect((card.data as DesignCallData).plan).toMatchObject({ resize: 1, unlink: 0 });
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      resized: 1,
      unlinked: 0,
    });
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject(size);
  });

  it('unlinks a bin that the layout refuses at its new size, as the plan says', async () => {
    // The drawer is 12 units tall, so a 15-unit bin does not fit in it.
    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const card = await prepared(call([{ path: 'height', value: 15 }]));
    expect((card.data as DesignCallData).plan).toMatchObject({ resize: 0, unlink: 1 });
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      resized: 0,
      unlinked: 1,
    });
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({ height: heightUnits(3) });
    expect(useLayoutStore.getState().layout.bins[0]?.linkedDesignId ?? null).toBeNull();
  });

  it('offers the combined Undo only while both steps are the last of their histories', async () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(designOwner.canUndo(card.id)).toBe(true);
    useHistoryStore.getState().amendPast((layout) => ({ ...layout, name: 'Late' }));
    expect(designOwner.canUndo(card.id)).toBe(true);
    createCqrsMutations(commandBus).updateBin(binId('a'), { label: 'Moved by hand' });
    expect(designOwner.canUndo(card.id)).toBe(false);
  });
});

describe('the design that a card is for', () => {
  it('refuses at Apply when the reader started another unsaved design', async () => {
    useDesignerStore.setState({ currentDesignId: null });
    const card = await prepared(call([{ path: 'height', value: 9 }]));
    useDesignerStore.getState().newDesign();
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
    });
    expect(useDesignerStore.getState().params.height).not.toBe(9);
  });

  it('checks the design that is open after the variant read, not the one before it', async () => {
    const params = useDesignerStore.getState().params;
    const parent = await saveDesign({
      name: 'Parent',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(parent)) throw new Error('no parent');
    const variant = await saveDesign({
      name: 'Variant',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
      variantOf: parent.value.id,
    });
    if (!isOk(variant)) throw new Error('no variant');
    const pending = prepareDesignCall(call([{ path: 'height', value: 9 }]));
    const session = useDesignerStore.getState().designSession;
    useDesignerStore.setState({ currentDesignId: variant.value.id, designSession: session + 1 });
    expect((await pending)?.settled).toMatchObject({ outcome: 'refused' });
  });

  it('refuses at Apply when the linked-bin plan moved since the card showed it', async () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const card = await prepared(call([{ path: 'width', value: 2 }]));
    expect((card.data as DesignCallData).plan).toMatchObject({ resize: 1, unlink: 0 });
    // A bin placed next to it leaves no room for the wider size.
    createCqrsMutations(commandBus).addBin(createTestBin({ id: binId('b'), x: gridUnits(1) }));
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
    });
    expect(useDesignerStore.getState().params.width).toBe(1);
  });

  it('counts the bins of its variants for a change that keeps the size', async () => {
    const params = useDesignerStore.getState().params;
    const variant = await saveDesign({
      name: 'Variant',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
      variantOf: designId('d1'),
    });
    if (!isOk(variant)) throw new Error('no variant');
    const parent = await saveDesign({
      id: designId('d1'),
      name: 'Screw bin',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(parent)) throw new Error('no parent');
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [createTestBin({ id: binId('v'), linkedDesignId: variant.value.id })],
      }),
    });
    const card = await prepared(call([{ path: 'label.enabled', value: true }]));
    expect((card.data as DesignCallData).plan).toMatchObject({ variantBins: 1, resize: 0 });
  });
});

describe('compartments of exact sizes', () => {
  const sized = (
    columns: unknown[],
    rows: unknown[] = [null],
    set: { path: string; value: unknown }[] = []
  ): BrowserCall => {
    const base = call(set);
    return { ...base, input: { ...(base.input as object), compartmentSizes: { columns, rows } } };
  };
  const widths = (): number[] => {
    const { params } = useDesignerStore.getState();
    const interior = dividedInterior(params);
    return [...new Set(params.compartments.cells)].map(
      (id) => compartmentCavityExact(params.compartments, id, interior)?.width ?? NaN
    );
  };

  beforeEach(() => {
    useDesignerStore
      .getState()
      .setParams({ width: 2, compartments: DEFAULT_BIN_PARAMS.compartments });
    useDesignerStore.setState((state) => {
      state.ui.interiorCard = 'standard';
      state.history = { past: [], future: [] };
    });
  });

  it('takes the captions off for null, and moves them when no change names them', async () => {
    const { params, setParams } = useDesignerStore.getState();
    setParams({
      compartments: {
        ...params.compartments,
        cols: 2,
        rows: 1,
        cells: [0, 1],
        compartmentTexts: ['Bits', 'Nuts'],
      },
    });
    const texts = async (set: { path: string; value: unknown }[]) => {
      const card = await prepared(sized([54, null], [null], set));
      const applied = await applyDesignCall(card, createCqrsMutations(commandBus));
      expect(applied).toMatchObject({ outcome: 'applied' });
      const { compartmentTexts } = useDesignerStore.getState().params.compartments;
      designOwner.undo(card.id);
      return compartmentTexts;
    };
    expect(await texts([])).toEqual(['Bits', 'Nuts']);
    expect(await texts([{ path: 'compartments.compartmentTexts', value: null }])).toBeUndefined();
  });

  it('takes as many columns as the designer has', () => {
    const lines = (count: number) =>
      proposeDesignChangesInput.safeParse({
        ...(call([]).input as object),
        compartmentSizes: { columns: new Array(count).fill(null), rows: [null] },
      }).success;
    expect(lines(DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID)).toBe(true);
    expect(lines(DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID + 1)).toBe(false);
  });

  it('takes a change under 0.1 mm, and shows it', async () => {
    const mutations = createCqrsMutations(commandBus);
    await applyDesignCall(await prepared(sized([54, null])), mutations);
    const card = await prepared(sized([54.04, null]));
    expect(card.settled).toBeUndefined();
    expect(await applyDesignCall(card, mutations)).toMatchObject({ outcome: 'applied' });
    expect(widths()[0]).toBeCloseTo(54.04, 2);
  });

  it('refuses Apply when the bin changed so that the sizes would not be those of the card', async () => {
    const card = await prepared(sized([54, null]));
    useDesignerStore.getState().setParams({ width: 3 });
    const before = useDesignerStore.getState().params;
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('other sizes'),
    });
    expect(useDesignerStore.getState().params).toBe(before);
  });

  it('applies the rest when the bin took the sizes of the card before Apply', async () => {
    const mutations = createCqrsMutations(commandBus);
    const input = sized([54, null], [null], [{ path: 'height', value: 9 }]);
    const card = await prepared(input);
    const early = await prepared(sized([54, null]));
    expect(await applyDesignCall(early, mutations)).toMatchObject({ outcome: 'applied' });
    expect(await applyDesignCall(card, mutations)).toMatchObject({ outcome: 'applied' });
    expect(useDesignerStore.getState().params.height).toBe(9);
    designOwner.undo(card.id);
    designOwner.undo(early.id);
  });

  it('opens the interior that the card names, both ways', async () => {
    const mutations = createCqrsMutations(commandBus);
    const interior = () => useDesignerStore.getState().ui.interiorCard;
    const choose = (card: 'standard' | 'bento') =>
      useDesignerStore.setState((state) => {
        state.ui.interiorCard = card;
      });
    const first = await prepared(sized([54, null]));
    await applyDesignCall(first, mutations);
    choose('standard');
    const second = await prepared(sized([50, null]));
    await applyDesignCall(second, mutations);
    expect(interior()).toBe('bento');
    const even = await prepared(sized([null, null]));
    expect((even.data as DesignCallData).changes).toContainEqual({
      path: 'compartments.interiorCard',
      from: 'bento',
      to: 'standard',
    });
    await applyDesignCall(even, mutations);
    expect(interior()).toBe('standard');
    for (const { id } of [even, second, first]) designOwner.undo(id);
  });

  it('raises a floor of the new compartments, in the same call or in a later one', async () => {
    const { params, setParams } = useDesignerStore.getState();
    setParams({
      compartments: { ...params.compartments, cols: 2, rows: 1, cells: [0, 1] },
    });
    const card = await prepared(
      sized([54, null], [null], [{ path: 'compartments.floorRaises', value: [3, null] }])
    );
    expect(card.settled).toBeUndefined();
    const mutations = createCqrsMutations(commandBus);
    expect(await applyDesignCall(card, mutations)).toMatchObject({ outcome: 'applied' });
    expect(useDesignerStore.getState().params.compartments.floorRaises).toEqual([3, null]);
    expect(widths()[0]).toBeCloseTo(54, 2);
    designOwner.undo(card.id);
    const first = await prepared(sized([54, null]));
    await applyDesignCall(first, mutations);
    const second = await prepared(call([{ path: 'compartments.floorRaises', value: [3, null] }]));
    expect(await applyDesignCall(second, mutations)).toMatchObject({ outcome: 'applied' });
    expect(useDesignerStore.getState().params.compartments.floorRaises?.[0]).toBe(3);
    expect(widths()[0]).toBeCloseTo(54, 2);
    designOwner.undo(second.id);
    designOwner.undo(first.id);
  });

  it('shows the sizes, writes them as one step and opens the Bento card', async () => {
    const before = useDesignerStore.getState().params;
    const card = await prepared(sized([54, null]));
    expect(card.settled).toBeUndefined();
    const { changes } = card.data as DesignCallData;
    expect(changes.map(({ path }) => path)).toEqual([
      'compartments.columnSizes',
      'compartments.interiorCard',
    ]);
    expect(changes[0].to).toMatch(/^54 \| \d+(\.\d)?$/);
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'applied',
    });
    expect(widths()[0]).toBeCloseTo(54, 2);
    expect(useDesignerStore.getState().ui.interiorCard).toBe('bento');
    expect(useDesignerStore.getState().history.past).toHaveLength(1);
    designOwner.undo(card.id);
    expect(useDesignerStore.getState().params).toEqual(before);
  });

  it('sizes the bin that set leaves, with captions for the new compartments', async () => {
    const texts = ['M3', 'M4', 'M5', 'M6'];
    const card = await prepared(
      sized(
        [20, 30, 40, null],
        [null],
        [
          { path: 'width', value: 4 },
          { path: 'compartments.compartmentTexts', value: texts },
        ]
      )
    );
    expect(card.settled).toBeUndefined();
    const applied = await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(applied).not.toHaveProperty('alsoChanged');
    expect(widths().slice(0, 3).map(Math.round)).toEqual([20, 30, 40]);
    expect(useDesignerStore.getState().params.compartments.compartmentTexts).toEqual(texts);
  });

  it('changes nothing for sizes that the design has already', async () => {
    await applyDesignCall(await prepared(sized([54, null])), createCqrsMutations(commandBus));
    expect((await prepared(sized([54, null]))).settled).toMatchObject({ outcome: 'refused' });
  });

  it.each([
    ['too wide', sized([500, null])],
    ['not filling', sized([10, 10])],
    ['negative', sized([-5, null])],
    ['a text', sized(['54', null])],
    ['empty', sized([], [null])],
    ['too many', sized(Array.from({ length: 5000 }, () => null))],
    [
      'with too many captions',
      sized(
        [54, null],
        [null],
        [{ path: 'compartments.compartmentTexts', value: ['a', 'b', 'c'] }]
      ),
    ],
    [
      'with captions that are no texts',
      sized([54, null], [null], [{ path: 'compartments.compartmentTexts', value: [1, 2] }]),
    ],
    [
      'with a caption that is too long',
      sized(
        [54, null],
        [null],
        [{ path: 'compartments.compartmentTexts', value: ['x'.repeat(60)] }]
      ),
    ],
    ['a grid in set too', sized([54, null], [null], [{ path: 'compartments.cols', value: 3 }])],
    ['a solid bin', sized([54, null], [null], [{ path: 'style', value: 'solid' }])],
  ])('refuses sizes that are %s', async (_name, browser) => {
    const before = useDesignerStore.getState().params;
    expect((await prepared(browser)).settled).toMatchObject({ outcome: 'refused' });
    expect(useDesignerStore.getState().params).toBe(before);
  });
});

describe('merged compartments', () => {
  const FRONT_LEFT = { firstColumn: 1, lastColumn: 2, firstRow: 1, lastRow: 1 };
  const SIZES = { columns: [20, 35, null], rows: [null, null] };

  beforeEach(() => {
    useDesignerStore
      .getState()
      .setParams({ width: 3, depth: 2, compartments: DEFAULT_BIN_PARAMS.compartments });
    useDesignerStore.setState({ history: { past: [], future: [] } });
  });

  it('previews what Apply writes, as one step that one Undo takes back', async () => {
    const before = useDesignerStore.getState().params;
    const card = await prepared(
      call(
        [
          { path: 'height', value: 5 },
          { path: 'compartments.compartmentTexts', value: ['Bits', 'Nuts'] },
        ],
        { compartmentSizes: SIZES, compartmentMerges: [FRONT_LEFT] }
      )
    );
    const { changes, sizes } = card.data as DesignCallData;
    expect(changes).toContainEqual({
      path: 'compartments.merged',
      from: null,
      to: [{ parts: 2, into: 1 }],
    });
    expect(sizes?.columns).toMatch(/^20 \| 35 \| /);
    previewDesignCall(card);
    const shown = useDesignPreviewStore.getState().session?.params;
    expect(shown?.compartments.compartmentTexts).toEqual(['Bits', 'Nuts']);
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'applied',
    });
    expect(useDesignerStore.getState().params).toEqual(shown);
    expect(useDesignerStore.getState().history.past).toHaveLength(1);
    designOwner.undo(card.id);
    expect(useDesignerStore.getState().params).toEqual(before);
  });

  it('refuses Apply on another grid than the card showed', async () => {
    useDesignerStore.getState().setCompartmentGrid(3, 2);
    const card = await prepared(call([], { compartmentMerges: [FRONT_LEFT] }));
    useDesignerStore.getState().setCompartmentGrid(4, 2);
    const before = useDesignerStore.getState().params;
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
      path: 'compartmentMerges',
    });
    expect(useDesignerStore.getState().params).toBe(before);
  });

  it('refuses sized merges when the bin has another size than on the card', async () => {
    const card = await prepared(
      call([], { compartmentSizes: SIZES, compartmentMerges: [FRONT_LEFT] })
    );
    useDesignerStore.getState().setParams({ width: 4 });
    expect(await applyDesignCall(card, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
      path: 'compartmentSizes',
    });
  });
});

describe('a new compartment grid', () => {
  it('builds a fresh grid as the grid buttons do, with the labels carried by position', async () => {
    const store = useDesignerStore.getState();
    store.setParams({
      width: 2,
      depth: 2,
      compartments: {
        ...store.params.compartments,
        cols: 2,
        rows: 2,
        cells: [0, 1, 2, 3],
        compartmentTexts: ['a', 'b', 'c', 'd'],
      },
    });
    const card = await prepared(call([{ path: 'compartments.cols', value: 1 }]));
    expect(card.settled).toBeUndefined();
    await applyDesignCall(card, createCqrsMutations(commandBus));
    expect(useDesignerStore.getState().params.compartments).toMatchObject({
      cols: 1,
      rows: 2,
      cells: [0, 1],
      compartmentTexts: ['a', 'c'],
    });
  });

  it('refuses a label longer than cloud sync takes', async () => {
    const card = await prepared(
      call([{ path: 'compartments.compartmentTexts', value: ['x'.repeat(60)] }])
    );
    expect(card.settled).toMatchObject({ outcome: 'refused' });
  });
});

describe('untrusted numbers', () => {
  it('refuses a huge compartment grid at once, before anything builds it', async () => {
    const started = cpuTimeMs();
    const card = await prepared(call([{ path: 'compartments.cols', value: 100_000_000 }]));
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'compartments.cols' });
    expect(cpuTimeMs() - started).toBeLessThan(timeBudget(1_000));
  });

  it('refuses a huge footprint before a custom shape resizes to it', async () => {
    const store = useDesignerStore.getState();
    store.setParams({ width: 2, depth: 2 });
    store.setCellMask({
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0],
    });
    const started = cpuTimeMs();
    const card = await prepared(call([{ path: 'width', value: 100_000_000 }]));
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'width' });
    expect(cpuTimeMs() - started).toBeLessThan(timeBudget(1_000));
  });
});

describe('a new design that goes into the open design', () => {
  const tray = (extra: object = {}): BrowserCall =>
    call(
      [
        { path: 'width', value: 2 },
        { path: 'depth', value: 3 },
      ],
      { target: 'new', name: 'Silverware tray', ...extra }
    );
  const alternative = (card: PreparedCall): PreparedCall => ({ ...card, alternative: true });

  it('offers the open design, with the plan of its linked bins', async () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const card = await prepared(tray());
    expect((card.data as DesignCallData).into).toEqual({
      designId: 'd1',
      session: useDesignerStore.getState().designSession,
      name: 'Screw bin',
      plan: { resize: 1, locked: 0, unlink: 0, variantBins: 0, collab: false },
    });
  });

  it('offers nothing for more designs, a variant, or an open item that is not a bin', async () => {
    const more = await prepared(
      tray({ more: [{ name: 'Second', set: [{ path: 'width', value: 3 }] }] })
    );
    expect((more.data as DesignCallData).into).toBeUndefined();

    useDesignerStore.setState({ itemKind: 'toolRack' });
    expect(((await prepared(tray())).data as DesignCallData).into).toBeUndefined();
    useDesignerStore.setState({ itemKind: 'bin' });

    const params = useDesignerStore.getState().params;
    const parent = await saveDesign({
      name: 'Parent',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(parent)) throw new Error('no parent');
    const variant = await saveDesign({
      name: 'Variant',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
      variantOf: parent.value.id,
    });
    if (!isOk(variant)) throw new Error('no variant');
    useDesignerStore.setState({ currentDesignId: variant.value.id });
    expect(((await prepared(tray())).data as DesignCallData).into).toBeUndefined();
  });

  it('writes the new design whole into the open design, as one step that Undo reverts', async () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const config = useDesignerStore.getState().params.cutoutConfig;
    useDesignerStore.getState().setParams({
      wallThickness: 2,
      cutoutConfig: { ...config, fillReference: 'floor', topOffset: 5 },
    });
    useDesignerStore.setState({ history: { past: [], future: [] } });
    const before = useDesignerStore.getState().params;
    const browser = tray();
    const proposed = prepareDesignChanges(null, browser.input, DESIGN_RULES);
    if (proposed.kind !== 'preview') throw new Error('refused');
    const card = await prepared(browser);

    const result = await applyDesignCall(alternative(card), createCqrsMutations(commandBus));
    expect(result).toEqual({
      outcome: 'applied',
      created: false,
      replaced: true,
      resized: 1,
      unlinked: 0,
      findings: [],
    });
    const state = useDesignerStore.getState();
    // The bin that the card showed.
    expect(state.params).toEqual(proposed.params);
    expect(state).toMatchObject({ currentDesignId: 'd1', designName: 'Screw bin' });
    expect(window.location.pathname).not.toBe('/designer');
    expect(state.history.past).toHaveLength(1);
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({
      width: gridUnits(2),
      depth: gridUnits(3),
    });

    designOwner.undo(card.id);
    expect(useDesignerStore.getState().params).toEqual(before);
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({ width: gridUnits(1) });
  });

  it('offers and writes nothing where the open design keeps other units than the card shows', async () => {
    const { gridUnitMmY, heightUnitMm, base } = useDesignerStore.getState().params;
    try {
      useDesignerStore.getState().setParams({ gridUnitMmY: 22 });
      expect(((await prepared(tray())).data as DesignCallData).into).toBeUndefined();

      useDesignerStore.getState().setParams({ gridUnitMmY });
      // A stackable lid reads the low profile also on a bin without sockets.
      useDesignerStore.getState().setParams({ base: { ...base, lowProfile: true } });
      const flat = await prepared(tray({ set: [{ path: 'base.style', value: 'flat' }] }));
      expect((flat.data as DesignCallData).into).toBeUndefined();
      useDesignerStore.getState().setParams({ base });

      const card = await prepared(tray());
      expect((card.data as DesignCallData).into).toBeDefined();
      useDesignerStore.getState().setParams({ heightUnitMm: 6 });
      const result = await applyDesignCall(alternative(card), createCqrsMutations(commandBus));
      expect(result).toMatchObject({ outcome: 'refused' });
      expect(JSON.stringify(result)).toContain('other grid, height, magnet or nozzle settings');
      expect(useDesignerStore.getState().params).toMatchObject({ width: 1, heightUnitMm: 6 });
    } finally {
      useDesignerStore.getState().setParams({ gridUnitMmY, heightUnitMm, base });
    }
  });

  it('offers the open design where it stores a default that the proposal leaves unset', async () => {
    const browser = tray();
    const proposed = prepareDesignChanges(null, browser.input, DESIGN_RULES);
    if (proposed.kind !== 'preview') throw new Error('refused');
    expect(proposed.params.magnetAnchor).toBeUndefined();
    const { magnetAnchor } = useDesignerStore.getState().params;
    try {
      useDesignerStore.getState().setParams({ magnetAnchor: 'edge' });
      const card = await prepared(browser);
      expect((card.data as DesignCallData).into).toBeDefined();
      const result = await applyDesignCall(alternative(card), createCqrsMutations(commandBus));
      expect(result).toMatchObject({ outcome: 'applied', replaced: true });
      expect(useDesignerStore.getState().params).toMatchObject({ width: 2, magnetAnchor: 'edge' });
    } finally {
      useDesignerStore.getState().setParams({ magnetAnchor });
    }
  });

  it('sets the designer up for the new design as a load does, and Undo puts it back', async () => {
    const memory = { bodyType: 'solid', cleared: [] };
    useDesignerStore.setState((state) => {
      state.ui.bodyTypeMemory = memory;
      state.ui.shapeEditorOpen = true;
      state.ui.halfGridMode = false;
    });
    useDesignerStore.setState({ history: { past: [], future: [] } });
    const card = await prepared(
      call(
        [
          { path: 'width', value: 1.5 },
          { path: 'depth', value: 3 },
          { path: 'style', value: 'solid' },
        ],
        { target: 'new', name: 'Half tray', pockets: [{ path: 'new.1', value: tape }] }
      )
    );
    const result = await applyDesignCall(alternative(card), createCqrsMutations(commandBus));
    // The counts would compare the pockets with a new design, not with the ones replaced.
    expect(result).toMatchObject({ outcome: 'applied', replaced: true });
    expect(result).not.toHaveProperty('pockets');
    expect(useDesignerStore.getState().params.cutouts).toHaveLength(1);
    expect(useDesignerStore.getState().ui).toMatchObject({
      halfGridMode: true,
      shapeEditorOpen: false,
      bodyTypeMemory: null,
    });

    designOwner.undo(card.id);
    expect(useDesignerStore.getState().ui).toMatchObject({
      halfGridMode: false,
      bodyTypeMemory: memory,
    });
  });

  it('refuses when the reader opened another design, or the linked bins changed', async () => {
    const card = await prepared(tray());
    useDesignerStore.setState({ currentDesignId: 'd2' });
    expect(await applyDesignCall(alternative(card), createCqrsMutations(commandBus))).toMatchObject(
      { outcome: 'refused' }
    );
    useDesignerStore.setState({ currentDesignId: 'd1' });

    useLayoutStore.setState({ layout: createTestLayout({ bins: [linked('a', 0)] }) });
    const result = await applyDesignCall(alternative(card), createCqrsMutations(commandBus));
    expect(result).toMatchObject({ outcome: 'refused' });
    expect(JSON.stringify(result)).toContain('placed bins');
    expect(useDesignerStore.getState().params.width).toBe(1);
  });
});
