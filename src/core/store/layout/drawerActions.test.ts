import { describe, it, expect, beforeEach } from 'vitest';
import { useLayoutStore } from '@/core/store/layout';
import { STAGING_ID, CONSTRAINTS } from '@/core/constants';
import { resetAllStores, createTestBin } from '@/test/testUtils';
import { gridUnits, heightUnits } from '@/core/types';

describe('drawerActions', () => {
  beforeEach(() => {
    resetAllStores();
  });

  describe('previewDrawerSize', () => {
    it('sizes the drawer within its limits and leaves a bin outside it alone', () => {
      const bin = createTestBin({
        layerId: useLayoutStore.getState().layout.layers[0].id,
        x: gridUnits(5),
        y: gridUnits(0),
      });
      useLayoutStore.setState((state) => ({ layout: { ...state.layout, bins: [bin] } }));

      useLayoutStore.getState().previewDrawerSize({ width: gridUnits(2) });
      expect(useLayoutStore.getState().layout.drawer.width).toBe(2);
      expect(useLayoutStore.getState().layout.bins).toEqual([bin]);

      useLayoutStore.getState().previewDrawerSize({ width: gridUnits(0), depth: gridUnits(999) });
      expect(useLayoutStore.getState().layout.drawer.width).toBe(CONSTRAINTS.GRID_MIN);
      expect(useLayoutStore.getState().layout.drawer.depth).toBe(CONSTRAINTS.GRID_MAX);
    });
  });

  describe('updateDrawer', () => {
    it('updates drawer width', () => {
      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ width: gridUnits(5) });
      expect(useLayoutStore.getState().layout.drawer.width).toBe(5);
    });

    it('updates drawer depth', () => {
      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ depth: gridUnits(6) });
      expect(useLayoutStore.getState().layout.drawer.depth).toBe(6);
    });

    it('clamps width to min', () => {
      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ width: gridUnits(0) });
      expect(useLayoutStore.getState().layout.drawer.width).toBe(CONSTRAINTS.GRID_MIN);
    });

    it('clamps width to max', () => {
      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ width: gridUnits(999) });
      expect(useLayoutStore.getState().layout.drawer.width).toBe(CONSTRAINTS.GRID_MAX);
    });

    it('clamps depth to min', () => {
      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ depth: gridUnits(-1) });
      expect(useLayoutStore.getState().layout.drawer.depth).toBe(CONSTRAINTS.GRID_MIN);
    });

    it('floors the height on the bins left after a resize stashes the rest', () => {
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({
        layout: {
          ...layout,
          drawer: { ...layout.drawer, width: gridUnits(6), height: heightUnits(12) },
          bins: [
            createTestBin({
              layerId: layout.layers[0].id,
              x: gridUnits(5),
              height: heightUnits(8),
            }),
          ],
        },
      });
      useLayoutStore.getState().updateDrawer({ width: gridUnits(4), height: heightUnits(2) });

      const after = useLayoutStore.getState().layout;
      expect(after.bins[0].layerId).toBe(STAGING_ID);
      expect(after.drawer.height).toBe(2);
    });

    it('clamps an empty drawer to the minimum layer height, ignoring layer heights', () => {
      const { updateDrawer } = useLayoutStore.getState();
      // The default layer is 3u, but with no bins nothing has to fit.
      updateDrawer({ height: heightUnits(1) });
      expect(useLayoutStore.getState().layout.drawer.height).toBe(CONSTRAINTS.MIN_LAYER_HEIGHT);
    });

    it('moves out-of-bounds bins to staging when shrinking', () => {
      const { addBin, updateDrawer, layout } = useLayoutStore.getState();
      const lid = layout.layers[0].id;
      const cid = layout.categories[0].id;

      // Place bin at (8, 0) — valid in 10-wide drawer
      addBin({
        layerId: lid,
        x: gridUnits(8),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: cid,
        label: '',
        notes: '',
      });
      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
      expect(useLayoutStore.getState().layout.bins[0].layerId).toBe(lid);

      // Shrink drawer to 5 wide — bin at x=8 is now out of bounds
      updateDrawer({ width: gridUnits(5) });
      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].layerId).toBe(STAGING_ID);
    });

    it('does not move bins already in staging', () => {
      // Manually set a bin in staging
      useLayoutStore.setState((state) => ({
        layout: {
          ...state.layout,
          bins: [createTestBin({ layerId: STAGING_ID, x: gridUnits(99), y: gridUnits(99) })],
        },
      }));

      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ width: gridUnits(3) });
      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].layerId).toBe(STAGING_ID);
    });

    it('keeps in-bounds bins on their layer after shrink', () => {
      const { addBin, updateDrawer, layout } = useLayoutStore.getState();
      const lid = layout.layers[0].id;
      const cid = layout.categories[0].id;

      addBin({
        layerId: lid,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: cid,
        label: '',
        notes: '',
      });
      updateDrawer({ width: gridUnits(5) });
      expect(useLayoutStore.getState().layout.bins[0].layerId).toBe(lid);
    });

    it('clamps a shrink to the custom outline bounding grid, shape untouched (#3149)', () => {
      const u = useLayoutStore.getState().layout.gridUnitMm as number;
      const outline = {
        vertices: [
          { x: 0, y: 0 },
          { x: 4.2 * u, y: 0 },
          { x: 4.2 * u, y: 4 * u },
          { x: 2 * u, y: 4 * u },
          { x: 2 * u, y: 6 * u },
          { x: 0, y: 6 * u },
        ],
      };
      useLayoutStore.setState((state) => ({
        layout: { ...state.layout, drawer: { ...state.layout.drawer, outline } },
      }));

      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ width: gridUnits(3), depth: gridUnits(3) });
      const drawer = useLayoutStore.getState().layout.drawer;
      expect(drawer.width).toBe(4.5);
      expect(drawer.depth).toBe(6);
      expect(drawer.outline).toBe(outline);
    });

    it('keeps the outline byte-identical across a grow', () => {
      const u = useLayoutStore.getState().layout.gridUnitMm as number;
      const outline = {
        vertices: [
          { x: 0, y: 0 },
          { x: 4 * u, y: 0 },
          { x: 4 * u, y: 2 * u },
          { x: 0, y: 2 * u },
        ],
      };
      useLayoutStore.setState((state) => ({
        layout: { ...state.layout, drawer: { ...state.layout.drawer, outline } },
      }));

      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ width: gridUnits(12), depth: gridUnits(9) });
      const drawer = useLayoutStore.getState().layout.drawer;
      expect(drawer.width).toBe(12);
      expect(drawer.outline).toBe(outline);
    });

    it('updates fractionalEdgeX', () => {
      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ fractionalEdgeX: 'start' });
      expect(useLayoutStore.getState().layout.drawer.fractionalEdgeX).toBe('start');
    });

    it('updates fractionalEdgeY', () => {
      const { updateDrawer } = useLayoutStore.getState();
      updateDrawer({ fractionalEdgeY: 'end' });
      expect(useLayoutStore.getState().layout.drawer.fractionalEdgeY).toBe('end');
    });
  });
});
