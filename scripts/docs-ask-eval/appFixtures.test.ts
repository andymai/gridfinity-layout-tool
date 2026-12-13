import { describe, expect, it } from 'vitest';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import {
  BOWL_BIN,
  OPEN_LAYOUT_ID,
  PLAN_PREVIEW_ID,
  SPOON_BIN,
  TOOL_PLAN,
  WORKBENCH,
  WORKBENCH_L_SHAPE,
  appCode,
  openedLayout,
} from './appFixtures';
import { GOLDEN } from './golden';

describe('the shaped workbench', () => {
  it('opens with its shape in A10, reads a grid shift, and takes a 5 mm shift to the right', async () => {
    const a10 = GOLDEN.find((golden) => golden.id === 'A10');
    expect(a10?.reader?.shape).toBe(WORKBENCH_L_SHAPE);
    const code = await appCode();
    const built = code.buildPlanLayout(WORKBENCH);
    if (!built.ok || !built.value) throw new Error('the workbench does not build');
    const layout = code.withOutline(built.value.layout, WORKBENCH_L_SHAPE);
    expect(code.summarizeLayout(layout).gridShift).toMatchObject({ gridShiftX: 0, gridShiftY: 0 });
    const prepared = code.prepareChanges(
      { id: OPEN_LAYOUT_ID, layout },
      {
        summary: 'Move the grid',
        ops: [{ op: 'setGridShift', x: 5 }],
      }
    );
    expect(prepared.kind).toBe('preview');
  });

  it('opens with its shape in BP07, and takes a grid shift as the baseplate page does', async () => {
    const bp07 = GOLDEN.find((golden) => golden.id === 'BP07');
    expect(bp07?.reader?.shape).toBe(WORKBENCH_L_SHAPE);
    const code = await appCode();
    const built = code.buildPlanLayout(WORKBENCH);
    if (!built.ok || !built.value) throw new Error('the workbench does not build');
    const layout = code.withOutline(built.value.layout, WORKBENCH_L_SHAPE);
    expect(code.readBaseplate(layout).baseplate?.gridShift).toMatchObject({
      gridShiftX: 0,
      gridShiftY: 0,
    });
    const prepared = code.prepareBaseplate(layout, {
      summary: 'Even gaps',
      set: [
        { path: 'gridShiftX', value: 3 },
        { path: 'gridShiftY', value: -2 },
      ],
    });
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
    expect(prepared.shift).toEqual({ x: 3, y: -2 });
    const applied = code.withBaseplate(layout, prepared.params, prepared.shift);
    expect(code.readBaseplate(applied).baseplate?.gridShift).toMatchObject({
      gridShiftX: 3,
      gridShiftY: -2,
    });
  });
});

describe('the unsaved plan', () => {
  it('opens in A13 as a plan, which takes changes in place, under the shared preview id', async () => {
    const a13 = GOLDEN.find((golden) => golden.id === 'A13');
    expect(a13?.reader).toMatchObject({ open: TOOL_PLAN, unsavedPlan: true, changes: 'apply' });
    expect(PLAN_PREVIEW_ID).toBe(SHARED_PREVIEW_ID);
    const code = await appCode();
    const built = code.buildPlanLayout(TOOL_PLAN);
    if (!built.ok || !built.value) throw new Error('the tool plan does not build');
    const { layout } = built.value;
    const long = code.summarizeLayout(layout).bins.find((bin) => bin.label === 'Long bin');
    expect(long).toMatchObject({ width: 2, depth: 6 });
    const input = { summary: 'Add a layer', ops: [{ op: 'addLayer', ref: 'top' }] };
    const plan = openedLayout(layout, true);
    expect(plan).toMatchObject({ id: SHARED_PREVIEW_ID, plan: true });
    expect(code.prepareChanges(plan, input).kind).toBe('preview');
    const { plan: _, ...shared } = plan;
    expect(code.prepareChanges(shared, input).kind).toBe('unavailable');
    expect(openedLayout(layout, false).id).toBe(OPEN_LAYOUT_ID);
  });
});

describe('the pocket fixtures', () => {
  it('reads the pockets of the open design as the panel does', async () => {
    const code = await appCode();
    expect(code.readCutouts(BOWL_BIN).cutouts?.pockets).toEqual([
      expect.objectContaining({ id: 'bowl', shape: 'circle', label: 'Bowl', uncut: null }),
    ]);
    expect(code.readCutouts(SPOON_BIN).cutouts?.pockets).toEqual([
      expect.objectContaining({ id: 'spoon', label: 'Spoon', uncut: null, splitDepth: null }),
    ]);
  });

  it('sets the scoop of the Bowl pocket with the app pocket code', async () => {
    const code = await appCode();
    const changed = code.changePockets(code.designParams(BOWL_BIN), [
      { path: 'bowl.scoop', value: 16 },
    ]);
    if (!changed.ok) throw new Error(changed.error.reason);
    expect(changed.value).toMatchObject({ added: 0, changed: 1, removed: 0 });
    const after = code.readCutouts({ ...BOWL_BIN, settings: changed.value.params });
    expect(after.cutouts?.pockets[0]?.scoop).toBe(16);
  });

  it('splits the Spoon pocket into two depths with the app pocket code', async () => {
    const code = await appCode();
    const changed = code.changePockets(code.designParams(SPOON_BIN), [
      { path: 'spoon.split', value: { a: [50, -1], b: [50, 30], cutDepth: 25 } },
    ]);
    if (!changed.ok) throw new Error(changed.error.reason);
    const after = code.readCutouts({ ...SPOON_BIN, settings: changed.value.params });
    expect(after.cutouts?.pockets[0]?.splitDepth).not.toBeNull();
  });

  it('refuses a change that the cutout editor refuses', async () => {
    const code = await appCode();
    const changed = code.changePockets(code.designParams(BOWL_BIN), [
      { path: 'bowl.width', value: 500 },
    ]);
    expect(changed.ok).toBe(false);
  });
});
