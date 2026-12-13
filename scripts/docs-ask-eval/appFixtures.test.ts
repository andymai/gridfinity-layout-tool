import { describe, expect, it } from 'vitest';
import { BOWL_BIN, CUT_CORNER, SPOON_BIN, WORKBENCH, appCode } from './appFixtures';

describe('the shaped drawer fixture', () => {
  it('reads a grid shift and takes one, as the baseplate page does', async () => {
    const code = await appCode();
    const built = code.buildPlanLayout(WORKBENCH);
    if (!built.value) throw new Error('The workbench does not build');
    const layout = code.withOutline(built.value.layout, CUT_CORNER);
    const read = code.readBaseplate(layout).baseplate;
    expect(read?.gridShift).toMatchObject({ gridShiftX: 0, gridShiftY: 0 });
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
