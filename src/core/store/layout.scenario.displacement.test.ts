import { describe, it, expect, beforeEach } from 'vitest';
import { useLayoutStore } from '@/core/store/layout';
import { createDefaultLayout, STAGING_ID } from '@/core/constants';
import { expectOk, expectErr } from '@/test/testUtils';
import { gridUnits, heightUnits } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

describe('bin displacement logic', () => {
  beforeEach(() => {
    useLayoutStore.setState({ layout: createDefaultLayout() });
  });

  describe('drawer resize causing bins to move to staging', () => {
    it('moves bins to staging when drawer width shrinks below bin position', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, updateDrawer } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add bin at far right edge of 10-wide drawer
      addBin({
        layerId,
        x: gridUnits(8),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: 'Edge bin',
        notes: '',
      });

      // Verify bin is on layer
      expect(useLayoutStore.getState().layout.bins[0].layerId).toBe(layerId);

      // Shrink drawer width to 5 (bin at x=8 is now out of bounds)
      updateDrawer({ width: gridUnits(5) });

      // Bin should be moved to staging
      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.layerId).toBe(STAGING_ID);
    });

    it('moves bins to staging when drawer depth shrinks below bin position', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, updateDrawer } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add bin at far top of 8-deep drawer
      addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(6),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      expect(useLayoutStore.getState().layout.bins[0].layerId).toBe(layerId);

      // Shrink drawer depth to 4
      updateDrawer({ depth: gridUnits(4) });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.layerId).toBe(STAGING_ID);
    });

    it('keeps bins in place when drawer resize does not affect them', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, updateDrawer } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add bin at origin
      addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      // Shrink drawer but bin still fits
      updateDrawer({ width: gridUnits(5), depth: gridUnits(5) });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.layerId).toBe(layerId);
      expect(bin.x).toBe(0);
      expect(bin.y).toBe(0);
    });

    it('moves only affected bins when multiple exist', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, updateDrawer } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add bin at origin (will survive resize)
      const result1 = addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: 'Survivor',
        notes: '',
      });
      const result1Value = expectOk(result1);

      // Add bin at edge (will be displaced)
      const result2 = addBin({
        layerId,
        x: gridUnits(8),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: 'Displaced',
        notes: '',
      });
      const result2Value = expectOk(result2);

      // Shrink drawer
      updateDrawer({ width: gridUnits(5) });

      const bins = useLayoutStore.getState().layout.bins;
      const survivorBin = bins.find((b) => b.id === result1Value);
      const displacedBin = bins.find((b) => b.id === result2Value);

      expect(survivorBin?.layerId).toBe(layerId);
      expect(displacedBin?.layerId).toBe(STAGING_ID);
    });

    it('displaces bin when it partially exceeds new drawer bounds', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, updateDrawer } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add 3-wide bin starting at x=3
      // Bin occupies x: 3, 4, 5 (ends at 6)
      addBin({
        layerId,
        x: gridUnits(3),
        y: gridUnits(0),
        width: gridUnits(3),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      // Shrink to width 5 - bin at x=3 with width=3 needs x+width <= 5
      // 3 + 3 = 6 > 5, so bin should be displaced
      updateDrawer({ width: gridUnits(5) });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.layerId).toBe(STAGING_ID);
    });
  });

  describe('drawer height changes', () => {
    it('clamps drawer height to the tallest stack, not the sum of layer heights', () => {
      const { updateDrawer, addLayer, addBin } = layoutCommands;
      const upper = addLayer();
      if (!upper.ok) throw new Error('addLayer failed');
      const { layers, categories } = useLayoutStore.getState().layout;
      const place = (layer: typeof upper.value, x: number) =>
        addBin({
          layerId: layer,
          x: gridUnits(x),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(1),
          height: heightUnits(3),
          category: categories[0].id,
          label: '',
          notes: '',
        });

      // Side by side, nothing stacks: the tallest stack is one 3u bin.
      place(layers[0].id, 0);
      place(upper.value, 2);
      updateDrawer({ height: heightUnits(4) });
      expect(useLayoutStore.getState().layout.drawer.height).toBe(4);

      // A second bin on top of the first makes a 6u stack.
      updateDrawer({ height: heightUnits(12) });
      place(upper.value, 0);
      updateDrawer({ height: heightUnits(4) });
      expect(useLayoutStore.getState().layout.drawer.height).toBe(6);
    });

    it('allows increasing drawer height freely', () => {
      const { updateDrawer } = layoutCommands;

      updateDrawer({ height: heightUnits(20) });

      const drawer = useLayoutStore.getState().layout.drawer;
      expect(drawer.height).toBe(20);
    });
  });

  describe('collision prevention when adding bins', () => {
    it('returns error when adding bin that would collide with existing', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add first bin
      addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(3),
        depth: gridUnits(3),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      // Try to add overlapping bin
      const result = addBin({
        layerId,
        x: gridUnits(2),
        y: gridUnits(2),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      expectErr(result);
      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
    });

    it('allows adding bin adjacent to existing bin', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      // Add adjacent bin (touching but not overlapping)
      const adjacentResult = addBin({
        layerId,
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      expectOk(adjacentResult);
      expect(useLayoutStore.getState().layout.bins).toHaveLength(2);
    });

    it('allows adding bin in same footprint on different layer', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, addLayer } = layoutCommands;
      const layer1Id = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add bin on layer 1 with layer's minimum height (no clearance = no protrusion)
      // Layer 1 default height is 3, so bin height must be >= 3
      addBin({
        layerId: layer1Id,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      // Add layer 2 (stacks on top of layer 1)
      const layer2Result = addLayer();
      const layer2ResultValue = expectOk(layer2Result);

      // Add bin on layer 2 in same footprint
      // Since layer 1 bin has no clearanceHeight, it doesn't protrude into layer 2
      // Layer 2 also has height 3, so bin must be >= 3
      const layer2BinResult = addBin({
        layerId: layer2ResultValue,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      expectOk(layer2BinResult);
      expect(useLayoutStore.getState().layout.bins).toHaveLength(2);
    });
  });

  describe('staging to grid movement', () => {
    it('successfully moves bin from staging to valid grid position', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, moveBinFromStaging } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add bin to staging
      const addResult = addBin({
        layerId: STAGING_ID,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });
      const addResultValue = expectOk(addResult);

      // Move to grid
      const moveResult = moveBinFromStaging(addResultValue, layerId, 0, 0);

      expectOk(moveResult);
      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.layerId).toBe(layerId);
      expect(bin.x).toBe(0);
      expect(bin.y).toBe(0);
    });

    it('fails to move bin from staging to occupied position', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, moveBinFromStaging } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add bin to grid
      addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(3),
        depth: gridUnits(3),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      const stagingResult = addBin({
        layerId: STAGING_ID,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });
      const stagingResultValue = expectOk(stagingResult);

      // Try to move to overlapping position
      const moveResult = moveBinFromStaging(stagingResultValue, layerId, 1, 1);

      expectErr(moveResult);

      // Bin should still be in staging
      const bin = useLayoutStore.getState().layout.bins.find((b) => b.id === stagingResultValue);
      expect(bin?.layerId).toBe(STAGING_ID);
    });

    it('fails to move bin from staging to out-of-bounds position', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, moveBinFromStaging } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add bin to staging
      const addResult = addBin({
        layerId: STAGING_ID,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(3),
        depth: gridUnits(3),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });
      const addResultValue = expectOk(addResult);

      // Try to move to position that would exceed bounds
      // Drawer is 10x8, bin is 3x3, so x=8 means x+width=11 > 10
      const moveResult = moveBinFromStaging(addResultValue, layerId, 8, 0);

      expectErr(moveResult);

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.layerId).toBe(STAGING_ID);
    });

    it('keeps the height of the bin on a layer of another height', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, addLayer, updateLayer, moveBinFromStaging } = layoutCommands;
      const categoryId = layout.categories[0].id;

      // Add second layer with different height
      const layer2Result = addLayer();
      const layer2ResultValue = expectOk(layer2Result);
      updateLayer(layer2ResultValue, { height: heightUnits(5) });

      // Add bin to staging with original height
      const addResult = addBin({
        layerId: STAGING_ID,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });
      const addResultValue = expectOk(addResult);

      // Move to layer 2
      moveBinFromStaging(addResultValue, layer2ResultValue, 0, 0);

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin).toMatchObject({ layerId: layer2ResultValue, height: 3 });
    });
  });

  describe('duplicate displacement to staging', () => {
    it('moves duplicate to staging when no adjacent space available', () => {
      const { layout } = useLayoutStore.getState();
      const { fillLayer, duplicateBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Fill entire layer with 1x1 bins
      fillLayer(layerId, 1, 1, categoryId);

      // Try to duplicate a bin - no adjacent space
      const bins = useLayoutStore.getState().layout.bins;
      const someBin = bins.find((b) => b.layerId === layerId);

      const dupResult = duplicateBin(someBin!.id);

      // Duplicate should go to staging
      const dupResultValue = expectOk(dupResult);
      const dupBin = useLayoutStore.getState().layout.bins.find((b) => b.id === dupResultValue);
      expect(dupBin?.layerId).toBe(STAGING_ID);
    });

    it('places duplicate adjacent when space is available', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, duplicateBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Add single bin with space around it
      const addResult = addBin({
        layerId,
        x: gridUnits(2),
        y: gridUnits(2),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });
      const addResultValue = expectOk(addResult);

      const dupResult = duplicateBin(addResultValue);

      const dupResultValue = expectOk(dupResult);
      const dupBin = useLayoutStore.getState().layout.bins.find((b) => b.id === dupResultValue);

      // Should be on the same layer, adjacent to original
      expect(dupBin?.layerId).toBe(layerId);
      // Check it's adjacent (one of: right, below, left, above)
      const isAdjacent =
        (dupBin?.x === 4 && dupBin?.y === 2) || // right
        (dupBin?.x === 2 && dupBin?.y === 0) || // below
        (dupBin?.x === 0 && dupBin?.y === 2) || // left
        (dupBin?.x === 2 && dupBin?.y === 4); // above
      expect(isAdjacent).toBe(true);
    });
  });
});
