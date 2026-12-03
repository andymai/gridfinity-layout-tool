import { describe, it, expect } from 'vitest';
import type { Cutout, PathPoint } from '@/features/bin-designer/types';
import {
  getEffectiveBounds,
  computeBounds,
  clampPosition,
  getEffectiveDepth,
  calculateCutoutResize,
  constrainGroupDrag,
  clampCornerRadius,
  getResizeCursor,
  MIN_CUTOUT_SIZE,
  snapToGrid,
  SNAP_GRID_SIZE,
  distributeHorizontally,
  distributeVertically,
  centerInBin,
  rotatePoint,
  getRotatedBounds,
  clampRotationToBounds,
  boardPositionRange,
  flipCutoutHorizontal,
  flipCutoutVertical,
  flipSelectionHorizontal,
  flipSelectionVertical,
} from './geometry';
import { rectFitsInMask, cutoutFitsInMask } from './maskFit';
import { translateCutoutPreview } from './cutoutHelpers';
import { mergeCutoutUpdate } from '../../../store/slices/cutoutSliceHelpers';
import { getCutoutOutline } from './cutoutOutline';
import { pointsBounds } from '@/shared/utils/pointsBounds';
import type { CellMask } from '@/shared/utils/cellMask';

const createCutout = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'test',
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 20,
  depth: 15,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

/** The outline's own box, measured independently of `getRotatedBounds`. */
function outlineBounds(cutout: Cutout) {
  return pointsBounds((getCutoutOutline(cutout) ?? []).flat());
}

/** A corner-only path cutout whose stored box is the points' own box. */
function pathCutout(points: readonly (readonly number[])[], rotation = 0): Cutout {
  const path: PathPoint[] = points.map(([x, y]) => ({
    x,
    y,
    handleIn: null,
    handleOut: null,
    symmetric: false,
  }));
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  return createCutout({
    shape: 'path',
    path,
    rotation,
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    depth: Math.max(...ys) - Math.min(...ys),
  });
}

describe('geometry', () => {
  describe('boardPositionRange', () => {
    it('puts a turned path whose outline sits off its box centre flush on each wall', () => {
      const tri = pathCutout(
        [
          [10, 10],
          [40, 10],
          [10, 20],
        ],
        30
      );
      const range = boardPositionRange(tri, 100, 80);
      const at = (x: number, y: number) => outlineBounds(translateCutoutPreview(tri, { x, y }));
      expect(at(range.minX, range.minY).minX).toBeCloseTo(0, 9);
      expect(at(range.minX, range.minY).minY).toBeCloseTo(0, 9);
      expect(at(range.maxX, range.maxY).maxX).toBeCloseTo(100, 9);
      expect(at(range.maxX, range.maxY).maxY).toBeCloseTo(80, 9);
    });
  });

  describe('getEffectiveBounds', () => {
    it('returns correct bounds for rectangle', () => {
      const cutout = createCutout({ x: 5, y: 10, width: 20, depth: 15 });
      const bounds = getEffectiveBounds(cutout);
      expect(bounds).toEqual({ minX: 5, minY: 10, maxX: 25, maxY: 25 });
    });

    it('returns bounds for circle using width and depth independently', () => {
      const cutout = createCutout({ shape: 'circle', x: 5, y: 10, width: 20, depth: 15 });
      const bounds = getEffectiveBounds(cutout);
      expect(bounds).toEqual({ minX: 5, minY: 10, maxX: 25, maxY: 25 });
    });
  });

  describe('computeBounds', () => {
    it('returns zero bounds for empty array', () => {
      const bounds = computeBounds([]);
      expect(bounds).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
    });

    it('computes bounds for single cutout', () => {
      const cutout = createCutout({ x: 5, y: 10, width: 20, depth: 15 });
      const bounds = computeBounds([cutout]);
      expect(bounds).toEqual({ minX: 5, minY: 10, maxX: 25, maxY: 25 });
    });

    it('computes combined bounds for multiple cutouts', () => {
      const c1 = createCutout({ x: 0, y: 0, width: 10, depth: 10 });
      const c2 = createCutout({ x: 20, y: 20, width: 10, depth: 10 });
      const bounds = computeBounds([c1, c2]);
      expect(bounds).toEqual({ minX: 0, minY: 0, maxX: 30, maxY: 30 });
    });
  });

  describe('clampPosition', () => {
    it('clamps position to keep cutout within bounds', () => {
      const cutout = createCutout({ x: 50, y: 50, width: 20, depth: 15 });
      const result = clampPosition(cutout, 40, 40);
      expect(result.x).toBe(20);
      expect(result.y).toBe(25);
    });

    it('clamps negative positions to zero', () => {
      const cutout = createCutout({ x: -5, y: -10, width: 20, depth: 15 });
      const result = clampPosition(cutout, 100, 100);
      expect(result.x).toBe(0);
      expect(result.y).toBe(0);
    });

    it('does not clamp positions already in bounds', () => {
      const cutout = createCutout({ x: 10, y: 10, width: 20, depth: 15 });
      const result = clampPosition(cutout, 100, 100);
      expect(result.x).toBe(10);
      expect(result.y).toBe(10);
    });
  });

  describe('getEffectiveDepth', () => {
    it('returns depth for rectangle', () => {
      const cutout = createCutout({ shape: 'rectangle', depth: 15 });
      expect(getEffectiveDepth(cutout)).toBe(15);
    });

    it('returns depth for circle (independent from width)', () => {
      const cutout = createCutout({ shape: 'circle', width: 20, depth: 12 });
      expect(getEffectiveDepth(cutout)).toBe(12);
    });
  });

  describe('calculateCutoutResize', () => {
    const start = { x: 10, y: 10, width: 20, depth: 15 };

    it('resizes SE corner outward', () => {
      const result = calculateCutoutResize(start, 'se', 40, 5, 100, 100, 'rectangle');
      // E: width = 40 - 10 = 30, S: newY = 5, depth = 25 - 5 = 20
      expect(result.x).toBe(10);
      expect(result.y).toBe(5);
      expect(result.width).toBe(30);
      expect(result.depth).toBe(20);
    });

    it('resizes NW corner outward', () => {
      const result = calculateCutoutResize(start, 'nw', 5, 30, 100, 100, 'rectangle');
      // W: newX = 5, width = 30 - 5 = 25, N: depth = 30 - 10 = 20 (clamped by binDepth)
      expect(result.x).toBe(5);
      expect(result.width).toBe(25);
      expect(result.depth).toBe(20);
    });

    it('enforces minimum size when squishing', () => {
      const result = calculateCutoutResize(start, 'se', 11, 24, 100, 100, 'rectangle');
      // E: width = max(2, 11 - 10) = 2 (MIN_CUTOUT_SIZE), S: newY = min(24, 25 - 2) = 23
      expect(result.width).toBeGreaterThanOrEqual(MIN_CUTOUT_SIZE);
      expect(result.depth).toBeGreaterThanOrEqual(MIN_CUTOUT_SIZE);
    });

    it('clamps to bin bounds on east edge', () => {
      const result = calculateCutoutResize(start, 'se', 120, 0, 50, 50, 'rectangle');
      // E: width = min(120 - 10, 50 - 10) = 40
      expect(result.x + result.width).toBeLessThanOrEqual(50);
    });

    it('clamps to bin bounds on west edge', () => {
      const result = calculateCutoutResize(start, 'nw', -10, 30, 100, 100, 'rectangle');
      expect(result.x).toBeGreaterThanOrEqual(0);
    });

    it('clamps to bin bounds on north edge', () => {
      const result = calculateCutoutResize(start, 'ne', 40, 120, 100, 50, 'rectangle');
      expect(result.y + result.depth).toBeLessThanOrEqual(50);
    });

    it('clamps to bin bounds on south edge', () => {
      const result = calculateCutoutResize(start, 'sw', 5, -10, 100, 100, 'rectangle');
      expect(result.y).toBeGreaterThanOrEqual(0);
    });

    it('resizes ellipse east handle (width changes, depth stays)', () => {
      const circleStart = { x: 20, y: 20, width: 10, depth: 10 };
      // cursor at (35, 25) → east resize → width = 35 - 20 = 15
      const result = calculateCutoutResize(circleStart, 'e', 35, 25, 100, 100, 'circle');
      expect(result.width).toBe(15);
      expect(result.depth).toBe(10);
    });

    it('enforces minimum size for circles', () => {
      const circleStart = { x: 20, y: 20, width: 10, depth: 10 };
      const result = calculateCutoutResize(circleStart, 'e', 21, 25, 100, 100, 'circle');
      expect(result.width).toBeGreaterThanOrEqual(MIN_CUTOUT_SIZE);
    });

    it('clamps circle to bin bounds', () => {
      const circleStart = { x: 5, y: 5, width: 10, depth: 10 };
      const result = calculateCutoutResize(circleStart, 'e', 50, 10, 20, 20, 'circle');
      expect(result.x + result.width).toBeLessThanOrEqual(20);
    });

    describe('on a turned shape', () => {
      const rect = { x: 20, y: 20, width: 20, depth: 10 };
      // The editor draws a turned shape clockwise-positive, as its outline does.
      const turn = (x: number, y: number, cx: number, cy: number, rotation: number) =>
        rotatePoint(x, y, cx, cy, -rotation);
      const cornerOf = (
        r: { x: number; y: number; width: number; depth: number },
        rotation: number,
        u: number,
        v: number
      ) =>
        turn(r.x + u * r.width, r.y + v * r.depth, r.x + r.width / 2, r.y + r.depth / 2, rotation);

      // At 180 degrees the east handle sits on the left of the board.
      it('grows a half-turned shape toward the handle it drags', () => {
        const result = calculateCutoutResize(rect, 'e', 15, 25, 100, 100, 'rectangle', 180);
        expect(result.x).toBeCloseTo(15, 9);
        expect(result.y).toBeCloseTo(20, 9);
        expect(result.width).toBeCloseTo(25, 9);
        expect(result.depth).toBeCloseTo(10, 9);
      });

      it.each([30, 90, 180, 270])(
        'keeps the far corner still and puts the dragged one on the cursor at %d degrees',
        (rotation) => {
          const anchor = cornerOf(rect, rotation, 0, 0);
          const cursor = turn(anchor.x + 25, anchor.y + 13, anchor.x, anchor.y, rotation);
          const result = calculateCutoutResize(
            rect,
            'ne',
            cursor.x,
            cursor.y,
            1000,
            1000,
            'rectangle',
            rotation
          );
          expect(result.width).toBeCloseTo(25, 9);
          expect(result.depth).toBeCloseTo(13, 9);
          const still = cornerOf(result, rotation, 0, 0);
          expect(still.x).toBeCloseTo(anchor.x, 9);
          expect(still.y).toBeCloseTo(anchor.y, 9);
          const dragged = cornerOf(result, rotation, 1, 1);
          expect(dragged.x).toBeCloseTo(cursor.x, 9);
          expect(dragged.y).toBeCloseTo(cursor.y, 9);
        }
      );

      it('keeps the far corner still when it snaps the size', () => {
        const anchor = cornerOf(rect, 90, 1, 1);
        const cursor = turn(anchor.x - 24.3, anchor.y - 12.8, anchor.x, anchor.y, 90);
        const half = (v: number) => Math.round(v * 2) / 2;
        const result = calculateCutoutResize(
          rect,
          'sw',
          cursor.x,
          cursor.y,
          1000,
          1000,
          'rectangle',
          90,
          false,
          false,
          half
        );
        expect(result.width).toBe(24.5);
        expect(result.depth).toBe(13);
        const still = cornerOf(result, 90, 1, 1);
        expect(still.x).toBeCloseTo(anchor.x, 9);
        expect(still.y).toBeCloseTo(anchor.y, 9);
      });

      it('stops the dragged edge at the wall and keeps the far edge', () => {
        const start = { x: 10, y: 10, width: 20, depth: 10 };
        // At 180 degrees the east edge is on the left, 10 mm from the wall.
        const result = calculateCutoutResize(start, 'e', -40, 15, 50, 50, 'rectangle', 180);
        expect(result.width).toBeCloseTo(30, 6);
        expect(result.depth).toBe(10);
        const bounds = getRotatedBounds({ ...result, rotation: 180, shape: 'rectangle' } as Cutout);
        expect(bounds.minX).toBeCloseTo(0, 6);
        expect(bounds.maxX).toBeCloseTo(30, 6);
      });

      it('keeps a part-turned outline in the bin', () => {
        const anchor = cornerOf(rect, 30, 0, 0);
        const cursor = turn(anchor.x + 200, anchor.y + 10, anchor.x, anchor.y, 30);
        const result = calculateCutoutResize(
          rect,
          'e',
          cursor.x,
          cursor.y,
          60,
          60,
          'rectangle',
          30
        );
        const bounds = getRotatedBounds({ ...result, rotation: 30, shape: 'rectangle' } as Cutout);
        expect(Math.max(bounds.maxX, bounds.maxY)).toBeCloseTo(60, 6);
        expect(Math.min(bounds.minX, bounds.minY)).toBeGreaterThanOrEqual(-1e-6);
        const still = cornerOf(result, 30, 0, 0);
        expect(still.x).toBeCloseTo(anchor.x, 6);
        expect(still.y).toBeCloseTo(anchor.y, 6);
      });

      it('lets a turned path grow until its outline, not its box, meets the wall', () => {
        // A diamond turned 45 degrees is an upright square half as wide as its turned box.
        const diamond = pathCutout(
          [
            [20, 10],
            [30, 20],
            [20, 30],
            [10, 20],
          ],
          45
        );
        const box = { x: diamond.x, y: diamond.y, width: diamond.width, depth: diamond.depth };
        const anchor = cornerOf(box, 45, 0, 0);
        const cursor = turn(anchor.x + 200, anchor.y, anchor.x, anchor.y, 45);
        const result = calculateCutoutResize(
          box,
          'e',
          cursor.x,
          cursor.y,
          40,
          40,
          'path',
          45,
          false,
          false,
          undefined,
          diamond.path
        );
        const grown = mergeCutoutUpdate(diamond, result);
        const outline = getRotatedBounds(grown);
        expect(Math.max(outline.maxX, outline.maxY)).toBeCloseTo(40, 6);
        expect(Math.min(outline.minX, outline.minY)).toBeGreaterThanOrEqual(-1e-6);
        const asBox = getRotatedBounds({ ...grown, shape: 'rectangle' });
        expect(Math.max(asBox.maxX, asBox.maxY)).toBeGreaterThan(40);
      });

      it('measures a turned curved path the same way a committed resize does', () => {
        // Four points with handles: a rounded lozenge whose curves set its outline.
        const k = 5.5;
        const curved: Cutout = {
          ...pathCutout([
            [20, 10],
            [30, 20],
            [20, 30],
            [10, 20],
          ]),
          rotation: 30,
        };
        const handles = [
          { dx: k, dy: 0 },
          { dx: 0, dy: k },
          { dx: -k, dy: 0 },
          { dx: 0, dy: -k },
        ];
        const path = (curved.path ?? []).map((p, i) => ({
          ...p,
          handleIn: { dx: -handles[i].dx, dy: -handles[i].dy },
          handleOut: handles[i],
          symmetric: true,
        }));
        const withCurves = { ...curved, path };
        const box = { x: curved.x, y: curved.y, width: curved.width, depth: curved.depth };
        const anchor = cornerOf(box, 30, 0, 0);
        const cursor = turn(anchor.x + 200, anchor.y, anchor.x, anchor.y, 30);
        const result = calculateCutoutResize(
          box,
          'e',
          cursor.x,
          cursor.y,
          40,
          40,
          'path',
          30,
          false,
          false,
          undefined,
          path
        );
        const outline = getRotatedBounds(mergeCutoutUpdate(withCurves, result));
        expect(Math.max(outline.maxX, outline.maxY)).toBeCloseTo(40, 2);
        expect(Math.max(outline.maxX, outline.maxY)).toBeLessThanOrEqual(40 + 1e-6);
      });

      it('stops a shallow curve at the wall once the stretch makes it count', () => {
        // The right edge bulges 0.034 mm. Its handles sit under the flatten
        // tolerance until a stretch grows them, so only the scaled curve shows
        // where it ends.
        const h = 0.045;
        const straight = pathCutout([
          [10, 80],
          [30, 80],
          [30, 90],
          [10, 90],
        ]);
        const path = (straight.path ?? []).map((p, i) =>
          i === 1
            ? { ...p, handleOut: { dx: h, dy: 10 / 3 } }
            : i === 2
              ? { ...p, handleIn: { dx: h, dy: -10 / 3 } }
              : p
        );
        const shallow = { ...straight, rotation: 90, path };
        const box = { x: 10, y: 80, width: 20, depth: 10 };
        const anchor = cornerOf(box, 90, 0, 0);
        const cursor = turn(anchor.x + 400, anchor.y, anchor.x, anchor.y, 90);
        const result = calculateCutoutResize(
          box,
          'e',
          cursor.x,
          cursor.y,
          100,
          100,
          'path',
          90,
          false,
          false,
          undefined,
          path
        );
        const outline = getRotatedBounds(mergeCutoutUpdate(shallow, result));
        const reach = Math.max(outline.maxX, outline.maxY, 100 - outline.minX, 100 - outline.minY);
        expect(reach).toBeCloseTo(100, 2);
        expect(reach).toBeLessThanOrEqual(100 + 1e-6);
      });

      it('keeps the Shift ratio when it snaps the size', () => {
        const cursor = turn(46.3, 25, 30, 25, 90);
        const result = calculateCutoutResize(
          rect,
          'e',
          cursor.x,
          cursor.y,
          1000,
          1000,
          'rectangle',
          90,
          true,
          false,
          (v: number) => Math.round(v)
        );
        expect(result.width).toBe(26);
        expect(result.depth).toBe(13);
      });
    });

    describe('alt-constrain (resize from center)', () => {
      it('resizes E handle symmetrically around center', () => {
        const start = { x: 10, y: 10, width: 20, depth: 15 };
        // Center at (20, 17.5). Cursor at x=35, width each side = |35-20| = 15
        const result = calculateCutoutResize(
          start,
          'e',
          35,
          17.5,
          100,
          100,
          'rectangle',
          0,
          false,
          true
        );
        expect(result.width).toBe(30); // 15 * 2
        expect(result.x).toBe(5); // 20 - 15
        expect(result.depth).toBe(15); // unchanged
      });

      it('resizes SE corner symmetrically around center', () => {
        const start = { x: 10, y: 10, width: 20, depth: 20 };
        // Center at (20, 20). Cursor at (30, 10)
        const result = calculateCutoutResize(
          start,
          'se',
          30,
          10,
          100,
          100,
          'rectangle',
          0,
          false,
          true
        );
        expect(result.width).toBe(20); // |30-20| * 2
        expect(result.depth).toBe(20); // |10-20| * 2
        expect(result.x).toBe(10); // 20 - 10
        expect(result.y).toBe(10); // 20 - 10
      });

      it('resizes N handle symmetrically around center', () => {
        const start = { x: 10, y: 10, width: 20, depth: 15 };
        // Center at (20, 17.5). Cursor at y=27.5 → halfD = 10
        const result = calculateCutoutResize(
          start,
          'n',
          20,
          27.5,
          100,
          100,
          'rectangle',
          0,
          false,
          true
        );
        expect(result.depth).toBe(20); // 10 * 2
        expect(result.y).toBe(7.5); // 17.5 - 10
        expect(result.width).toBe(20); // unchanged
      });
    });
  });

  describe('constrainGroupDrag', () => {
    it('allows drag within bounds', () => {
      const cutouts = [createCutout({ x: 10, y: 10, width: 20, depth: 15 })];
      const result = constrainGroupDrag(cutouts, 5, 5, 100, 100);
      expect(result).toEqual({ dx: 5, dy: 5 });
    });

    it('clamps positive drag to keep within bounds', () => {
      const cutouts = [createCutout({ x: 70, y: 80, width: 20, depth: 15 })];
      // maxX=90, binWidth=100 → max dx = 10
      // maxY=95, binDepth=100 → max dy = 5
      const result = constrainGroupDrag(cutouts, 20, 20, 100, 100);
      expect(result.dx).toBe(10);
      expect(result.dy).toBe(5);
    });

    it('clamps negative drag to keep within bounds', () => {
      const cutouts = [createCutout({ x: 5, y: 3, width: 20, depth: 15 })];
      const result = constrainGroupDrag(cutouts, -10, -10, 100, 100);
      expect(result.dx).toBe(-5);
      expect(result.dy).toBe(-3);
    });

    it('constrains multi-cutout group', () => {
      const cutouts = [
        createCutout({ x: 5, y: 5, width: 10, depth: 10 }),
        createCutout({ x: 80, y: 80, width: 10, depth: 10 }),
      ];
      // minX=5 → max negative dx=-5, maxX=90 → max positive dx=10
      const result = constrainGroupDrag(cutouts, 20, 20, 100, 100);
      expect(result.dx).toBe(10);
      expect(result.dy).toBe(10);
    });
  });

  describe('clampCornerRadius', () => {
    it('returns radius when within bounds', () => {
      expect(clampCornerRadius(5, 20, 30)).toBe(5);
    });

    it('clamps to half of smaller dimension', () => {
      expect(clampCornerRadius(15, 20, 10)).toBe(5);
    });

    it('clamps to half of width when width is smaller', () => {
      expect(clampCornerRadius(15, 10, 20)).toBe(5);
    });
  });

  describe('getResizeCursor', () => {
    it('returns nwse-resize for nw and se handles', () => {
      expect(getResizeCursor('nw')).toBe('nwse-resize');
      expect(getResizeCursor('se')).toBe('nwse-resize');
    });

    it('returns nesw-resize for ne and sw handles', () => {
      expect(getResizeCursor('ne')).toBe('nesw-resize');
      expect(getResizeCursor('sw')).toBe('nesw-resize');
    });

    it('returns ns-resize for n and s handles', () => {
      expect(getResizeCursor('n')).toBe('ns-resize');
      expect(getResizeCursor('s')).toBe('ns-resize');
    });

    it('returns ew-resize for e and w handles', () => {
      expect(getResizeCursor('e')).toBe('ew-resize');
      expect(getResizeCursor('w')).toBe('ew-resize');
    });
  });

  describe('MIN_CUTOUT_SIZE', () => {
    it('is a positive number', () => {
      expect(MIN_CUTOUT_SIZE).toBeGreaterThan(0);
      expect(MIN_CUTOUT_SIZE).toBe(2);
    });
  });

  describe('snapToGrid', () => {
    it('snaps to nearest integer (1mm grid)', () => {
      expect(snapToGrid(0.4)).toBe(0);
      expect(snapToGrid(1.2)).toBe(1);
      expect(snapToGrid(2.7)).toBe(3);
      expect(snapToGrid(5.5)).toBe(6);
    });

    it('rounds up from 0.5', () => {
      expect(snapToGrid(0.5)).toBe(1);
      expect(snapToGrid(1.5)).toBe(2);
      expect(snapToGrid(10.5)).toBe(11);
    });

    it('handles negative values', () => {
      expect(snapToGrid(-0.4)).toBe(-0);
      expect(snapToGrid(-1.2)).toBe(-1);
      expect(snapToGrid(-2.7)).toBe(-3);
      expect(snapToGrid(-0.5)).toBe(-0);
    });

    it('supports custom grid size (e.g., 0.5mm)', () => {
      expect(snapToGrid(1.2, 0.5)).toBe(1);
      expect(snapToGrid(1.3, 0.5)).toBe(1.5);
      expect(snapToGrid(1.7, 0.5)).toBe(1.5);
      expect(snapToGrid(1.8, 0.5)).toBe(2);
    });

    it('returns 0 for 0', () => {
      expect(snapToGrid(0)).toBe(0);
      expect(snapToGrid(0, 0.5)).toBe(0);
    });

    it('uses SNAP_GRID_SIZE default', () => {
      expect(SNAP_GRID_SIZE).toBe(1);
    });
  });

  describe('distributeHorizontally', () => {
    it('returns empty for less than 3 cutouts', () => {
      const cutouts = [
        createCutout({ id: 'a', x: 10, width: 20 }),
        createCutout({ id: 'b', x: 40, width: 20 }),
      ];
      const result = distributeHorizontally(cutouts, 100);
      expect(result).toEqual({});
    });

    it('distributes 3 cutouts evenly', () => {
      const cutouts = [
        createCutout({ id: 'a', x: 10, width: 10 }),
        createCutout({ id: 'b', x: 50, width: 10 }),
        createCutout({ id: 'c', x: 30, width: 10 }),
      ];
      const result = distributeHorizontally(cutouts, 100);

      // After sorting: a(10), c(30), b(50)
      // Total span: (50 + 10) - 10 = 50
      // Total widths: 30
      // Gap: (50 - 30) / 2 = 10
      // Positions: a=10, c=10+10+10=30, b=30+10+10=50
      expect(result.a.x).toBe(10);
      expect(result.c.x).toBe(30);
      expect(result.b.x).toBe(50);
    });

    it('preserves first and last positions', () => {
      const cutouts = [
        createCutout({ id: 'a', x: 5, width: 10 }),
        createCutout({ id: 'b', x: 85, width: 10 }),
        createCutout({ id: 'c', x: 50, width: 10 }),
      ];
      const result = distributeHorizontally(cutouts, 100);

      // First cutout should stay at x=5
      // Last cutout should stay at x=85
      expect(result.a.x).toBe(5);
      expect(result.b.x).toBe(85);
      // Middle should be distributed evenly
      expect(result.c.x).toBeGreaterThan(5);
      expect(result.c.x).toBeLessThan(85);
    });
  });

  describe('distributeVertically', () => {
    it('returns empty for less than 3 cutouts', () => {
      const cutouts = [
        createCutout({ id: 'a', y: 10, depth: 15 }),
        createCutout({ id: 'b', y: 40, depth: 15 }),
      ];
      const result = distributeVertically(cutouts, 100);
      expect(result).toEqual({});
    });

    it('distributes 3 cutouts evenly', () => {
      const cutouts = [
        createCutout({ id: 'a', y: 10, depth: 10 }),
        createCutout({ id: 'b', y: 60, depth: 10 }),
        createCutout({ id: 'c', y: 35, depth: 10 }),
      ];
      const result = distributeVertically(cutouts, 100);

      // After sorting: a(10), c(35), b(60)
      // Total span: (60 + 10) - 10 = 60
      // Total depths: 30
      // Gap: (60 - 30) / 2 = 15
      // Positions: a=10, c=10+10+15=35, b=35+10+15=60
      expect(result.a.y).toBe(10);
      expect(result.c.y).toBe(35);
      expect(result.b.y).toBe(60);
    });

    it('preserves first and last positions', () => {
      const cutouts = [
        createCutout({ id: 'a', y: 5, depth: 10 }),
        createCutout({ id: 'b', y: 80, depth: 10 }),
        createCutout({ id: 'c', y: 40, depth: 10 }),
      ];
      const result = distributeVertically(cutouts, 100);

      expect(result.a.y).toBe(5);
      expect(result.b.y).toBe(80);
      expect(result.c.y).toBeGreaterThan(5);
      expect(result.c.y).toBeLessThan(80);
    });

    it('handles circles using depth field', () => {
      const cutouts = [
        createCutout({ id: 'a', shape: 'circle', y: 10, width: 10, depth: 10 }),
        createCutout({ id: 'b', shape: 'circle', y: 60, width: 10, depth: 10 }),
        createCutout({ id: 'c', shape: 'circle', y: 35, width: 10, depth: 10 }),
      ];
      const result = distributeVertically(cutouts, 100);

      expect(result.a.y).toBe(10);
      expect(result.c.y).toBe(35);
      expect(result.b.y).toBe(60);
    });
  });

  describe('centerInBin', () => {
    it('centers single cutout', () => {
      const cutouts = [createCutout({ id: 'a', x: 0, y: 0, width: 20, depth: 15 })];
      const result = centerInBin(cutouts, 100, 100);

      // Centered position: (100 - 20) / 2 = 40, (100 - 15) / 2 = 42.5
      expect(result.a.x).toBe(40);
      expect(result.a.y).toBe(42.5);
    });

    it('centers group of cutouts', () => {
      const cutouts = [
        createCutout({ id: 'a', x: 10, y: 10, width: 20, depth: 15 }),
        createCutout({ id: 'b', x: 40, y: 30, width: 20, depth: 15 }),
      ];
      const result = centerInBin(cutouts, 100, 100);

      // Group bounds: minX=10, maxX=60, minY=10, maxY=45
      // Group size: 50 x 35
      // Center offset: dx = (100 - 50) / 2 - 10 = 15, dy = (100 - 35) / 2 - 10 = 22.5
      expect(result.a.x).toBe(25);
      expect(result.a.y).toBe(32.5);
      expect(result.b.x).toBe(55);
      expect(result.b.y).toBe(52.5);
    });

    it('handles already centered cutouts', () => {
      const cutouts = [createCutout({ id: 'a', x: 40, y: 42.5, width: 20, depth: 15 })];
      const result = centerInBin(cutouts, 100, 100);

      // Should remain at center
      expect(result.a.x).toBe(40);
      expect(result.a.y).toBe(42.5);
    });

    it('returns empty for empty cutouts array', () => {
      const result = centerInBin([], 100, 100);
      expect(result).toEqual({});
    });

    it('centers a repeat by its whole pattern, not just the master', () => {
      const cutouts = [
        createCutout({
          id: 'a',
          x: 0,
          y: 0,
          width: 10,
          depth: 10,
          array: {
            mode: 'grid',
            cols: 2,
            rows: 2,
            pitchX: 20,
            pitchY: 20,
            count: 4,
            radius: 20,
            startAngle: 0,
            rotateToCenter: false,
          },
        }),
      ];
      const result = centerInBin(cutouts, 100, 100);

      // The pattern spans 30x30 (master box plus one 20mm pitch step per
      // axis), so centred it runs 35..65 — the master sits at 35, while
      // centring the master alone would have put it at 45.
      expect(result.a.x).toBe(35);
      expect(result.a.y).toBe(35);
    });

    it('leaves the other axis exactly where the user put it', () => {
      // The whole point of the single-axis modes: centring both at once
      // discards a position that was placed deliberately.
      const cutouts = [createCutout({ id: 'a', x: 3, y: 7, width: 20, depth: 15 })];

      const onX = centerInBin(cutouts, 100, 100, 'x');
      expect(onX.a.x).toBe(40);
      expect(onX.a.y).toBe(7);

      const onY = centerInBin(cutouts, 100, 100, 'y');
      expect(onY.a.x).toBe(3);
      expect(onY.a.y).toBe(42.5);
    });

    it("defaults to both axes, so the existing callers' behaviour is unchanged", () => {
      const cutouts = [createCutout({ id: 'a', x: 3, y: 7, width: 20, depth: 15 })];
      expect(centerInBin(cutouts, 100, 100)).toEqual(centerInBin(cutouts, 100, 100, 'both'));
    });

    it('moves a multi-cutout selection by one shared delta on the chosen axis', () => {
      // Relative offsets survive a single-axis centre exactly as they do a
      // both-axis one — the selection moves as a unit or not at all.
      const cutouts = [
        createCutout({ id: 'a', x: 10, y: 10, width: 20, depth: 15 }),
        createCutout({ id: 'b', x: 40, y: 30, width: 20, depth: 15 }),
      ];
      const result = centerInBin(cutouts, 100, 100, 'x');
      expect(result.b.x - result.a.x).toBe(30);
      expect(result.a.y).toBe(10);
      expect(result.b.y).toBe(30);
      expect(result.a.x).toBe(25);
    });
  });

  describe('rotatePoint', () => {
    it('returns identity for 0°', () => {
      const result = rotatePoint(10, 5, 0, 0, 0);
      expect(result.x).toBeCloseTo(10);
      expect(result.y).toBeCloseTo(5);
    });

    it('rotates 90° counter-clockwise around origin', () => {
      const result = rotatePoint(10, 0, 0, 0, 90);
      expect(result.x).toBeCloseTo(0);
      expect(result.y).toBeCloseTo(10);
    });

    it('rotates 180° around origin', () => {
      const result = rotatePoint(10, 5, 0, 0, 180);
      expect(result.x).toBeCloseTo(-10);
      expect(result.y).toBeCloseTo(-5);
    });

    it('rotates 270° around origin', () => {
      const result = rotatePoint(10, 0, 0, 0, 270);
      expect(result.x).toBeCloseTo(0);
      expect(result.y).toBeCloseTo(-10);
    });

    it('rotates around non-origin center', () => {
      // Point (15, 10) rotated 90° around (10, 10) → (10, 15)
      const result = rotatePoint(15, 10, 10, 10, 90);
      expect(result.x).toBeCloseTo(10);
      expect(result.y).toBeCloseTo(15);
    });
  });

  describe('getRotatedBounds', () => {
    it('keeps a turned circle inside its own box', () => {
      const circle = createCutout({ shape: 'circle', x: 10, y: 10, width: 20, depth: 20 });
      const b = getRotatedBounds({ ...circle, rotation: 45 });
      expect(b.minX).toBeCloseTo(10, 9);
      expect(b.maxX).toBeCloseTo(30, 9);
      expect(b.minY).toBeCloseTo(10, 9);
      expect(b.maxY).toBeCloseTo(30, 9);
    });

    it('measures a turned ellipse by its outline', () => {
      const ellipse = createCutout({ shape: 'circle', x: 0, y: 0, width: 40, depth: 20 });
      const b = getRotatedBounds({ ...ellipse, rotation: 45 });
      expect(b.maxX - b.minX).toBeCloseTo(2 * Math.sqrt(250), 9);
      expect(b.maxY - b.minY).toBeCloseTo(2 * Math.sqrt(250), 9);
    });

    it('returns unrotated bounds for 0° rotation', () => {
      const cutout = createCutout({ x: 10, y: 10, width: 20, depth: 10, rotation: 0 });
      const bounds = getRotatedBounds(cutout);
      expect(bounds).toEqual({ minX: 10, minY: 10, maxX: 30, maxY: 20 });
    });

    it('computes AABB for 45° rotated rectangle', () => {
      // 20x10 rect centered at (20, 15), rotated 45°
      const cutout = createCutout({ x: 10, y: 10, width: 20, depth: 10, rotation: 45 });
      const bounds = getRotatedBounds(cutout);
      const cos45 = Math.cos(Math.PI / 4);
      const expectedHalfW = 10 * cos45 + 5 * cos45; // hw*cos + hd*sin
      expect(bounds.minX).toBeCloseTo(20 - expectedHalfW);
      expect(bounds.maxX).toBeCloseTo(20 + expectedHalfW);
    });

    it('computes AABB for 90° rotated rectangle', () => {
      // 20x10 rect at (10, 10), rotated 90° → becomes 10x20
      const cutout = createCutout({ x: 10, y: 10, width: 20, depth: 10, rotation: 90 });
      const bounds = getRotatedBounds(cutout);
      // Center at (20, 15), rotated 90°: halfW = 0 + 5 = 5, halfD = 10 + 0 = 10
      expect(bounds.minX).toBeCloseTo(15);
      expect(bounds.maxX).toBeCloseTo(25);
      expect(bounds.minY).toBeCloseTo(5);
      expect(bounds.maxY).toBeCloseTo(25);
    });

    it('handles circles (same as unrotated since circle AABB is symmetric)', () => {
      const cutout = createCutout({
        shape: 'circle',
        x: 10,
        y: 10,
        width: 20,
        depth: 20,
        rotation: 0,
      });
      const bounds = getRotatedBounds(cutout);
      expect(bounds).toEqual({ minX: 10, minY: 10, maxX: 30, maxY: 30 });
    });
  });

  describe('clampRotationToBounds', () => {
    it('returns proposed angle when it fits', () => {
      const cutout = createCutout({ x: 40, y: 40, width: 20, depth: 10, rotation: 0 });
      const result = clampRotationToBounds(cutout, 45, 100, 100);
      expect(result).toBe(45);
    });

    it('clamps angle when rotation would exceed bounds', () => {
      // Large rectangle near corner: rotation would push it out
      const cutout = createCutout({ x: 0, y: 0, width: 50, depth: 10, rotation: 0 });
      const result = clampRotationToBounds(cutout, 90, 50, 50);
      // At 90°, a 50x10 becomes 10x50 — fits if centered properly but x=0,y=0
      // with center at (25, 5), rotated 90° AABB: halfW=5, halfD=25 → minY=5-25=-20 → out of bounds
      expect(result).toBeLessThan(90);
      expect(result).toBeGreaterThanOrEqual(0);
    });

    it('lets a diagonal trace turn straight when the straight tool fits', () => {
      // A 100 × 10 bar traced at 45°: its stored box is a 77.8 mm square, and
      // that square turned 45° is 110 mm tall, taller than the 80 mm board.
      const bar = pathCutout(
        [
          [-50, -5],
          [50, -5],
          [50, 5],
          [-50, 5],
        ].map(([along, across]) => [
          60 + (along - across) * Math.SQRT1_2,
          40 + (along + across) * Math.SQRT1_2,
        ])
      );
      expect(clampRotationToBounds(bar, 45, 120, 80)).toBe(45);
    });

    it('returns current rotation when no rotation fits', () => {
      // Cutout that barely fits at 0° — any rotation would overflow
      const cutout = createCutout({ x: 0, y: 0, width: 100, depth: 50, rotation: 0 });
      const result = clampRotationToBounds(cutout, 90, 100, 50);
      expect(result).toBeCloseTo(0, 0);
    });

    // A typed W/H past the board is kept rather than truncated, so the
    // cutout can already be out of bounds. Freezing its angle would make the
    // rotation field a silent no-op — the exact failure this issue is about.
    it('lets rotation through for a cutout already outside the board', () => {
      const cutout = createCutout({ x: 0, y: 0, width: 156, depth: 20, rotation: 0 });
      expect(clampRotationToBounds(cutout, 45, 100, 100)).toBe(45);
    });
  });

  describe('flipCutoutHorizontal', () => {
    it('returns 0° for rectangle at 0°', () => {
      const cutout = createCutout({ rotation: 0 });
      const result = flipCutoutHorizontal(cutout);
      expect(result.rotation).toBe(0);
    });

    it('flips 45° rectangle to 315°', () => {
      const cutout = createCutout({ rotation: 45 });
      const result = flipCutoutHorizontal(cutout);
      expect(result.rotation).toBe(315);
    });

    it('flips 90° rectangle to 270°', () => {
      const cutout = createCutout({ rotation: 90 });
      const result = flipCutoutHorizontal(cutout);
      expect(result.rotation).toBe(270);
    });

    it('flips circle the same as rectangle', () => {
      const cutout = createCutout({ shape: 'circle', rotation: 30 });
      const result = flipCutoutHorizontal(cutout);
      expect(result.rotation).toBe(330);
    });

    it('mirrors path points horizontally without swapping handles', () => {
      const cutout = createCutout({
        shape: 'path',
        path: [
          { x: 10, y: 5, handleIn: null, handleOut: { dx: 2, dy: 3 }, symmetric: false },
          { x: 20, y: 5, handleIn: { dx: -1, dy: 1 }, handleOut: null, symmetric: false },
        ],
      });
      const result = flipCutoutHorizontal(cutout);
      // Center X = (10+20)/2 = 15
      // Point 0: x = 2*15 - 10 = 20, handleOut X negated: dx=-2, dy=3
      // Point 1: x = 2*15 - 20 = 10, handleIn X negated: dx=1, dy=1
      expect(result.path).toBeDefined();
      const path = result.path as PathPoint[];
      expect(path[0].x).toBe(20);
      expect(path[0].y).toBe(5);
      expect(path[0].handleIn).toBeNull();
      expect(path[0].handleOut).toEqual({ dx: -2, dy: 3 });
      expect(path[1].x).toBe(10);
      expect(path[1].y).toBe(5);
      expect(path[1].handleIn).toEqual({ dx: 1, dy: 1 });
      expect(path[1].handleOut).toBeNull();
    });

    it('returns updated bounding box fields for path shapes', () => {
      const cutout = createCutout({
        shape: 'path',
        x: 10,
        y: 5,
        width: 10,
        depth: 0,
        path: [
          { x: 10, y: 5, handleIn: null, handleOut: null, symmetric: false },
          { x: 20, y: 5, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
      const result = flipCutoutHorizontal(cutout);
      expect(result.x).toBeDefined();
      expect(result.y).toBeDefined();
      expect(result.width).toBeDefined();
      expect(result.depth).toBeDefined();
    });

    it('does not set rotation for path shapes', () => {
      const cutout = createCutout({
        shape: 'path',
        path: [
          { x: 0, y: 0, handleIn: null, handleOut: null, symmetric: false },
          { x: 10, y: 10, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
      const result = flipCutoutHorizontal(cutout);
      expect(result.rotation).toBeUndefined();
      expect(result.path).toBeDefined();
    });
  });

  describe('flipCutoutVertical', () => {
    it('returns 180° for rectangle at 0°', () => {
      const cutout = createCutout({ rotation: 0 });
      const result = flipCutoutVertical(cutout);
      expect(result.rotation).toBe(180);
    });

    it('flips 45° rectangle to 135°', () => {
      const cutout = createCutout({ rotation: 45 });
      const result = flipCutoutVertical(cutout);
      expect(result.rotation).toBe(135);
    });

    it('flips 90° rectangle to 90°', () => {
      const cutout = createCutout({ rotation: 90 });
      const result = flipCutoutVertical(cutout);
      expect(result.rotation).toBe(90);
    });

    it('flips 270° to 270° (symmetric case)', () => {
      const cutout = createCutout({ rotation: 270 });
      const result = flipCutoutVertical(cutout);
      expect(result.rotation).toBe(270);
    });

    it('mirrors path points vertically without swapping handles', () => {
      const cutout = createCutout({
        shape: 'path',
        path: [
          { x: 5, y: 10, handleIn: null, handleOut: { dx: 2, dy: 3 }, symmetric: false },
          { x: 5, y: 20, handleIn: { dx: -1, dy: -2 }, handleOut: null, symmetric: false },
        ],
      });
      const result = flipCutoutVertical(cutout);
      // Center Y = (10+20)/2 = 15
      // Point 0: y = 2*15 - 10 = 20, handleOut Y negated: dx=2, dy=-3
      // Point 1: y = 2*15 - 20 = 10, handleIn Y negated: dx=-1, dy=2
      expect(result.path).toBeDefined();
      const path = result.path as PathPoint[];
      expect(path[0].x).toBe(5);
      expect(path[0].y).toBe(20);
      expect(path[0].handleIn).toBeNull();
      expect(path[0].handleOut).toEqual({ dx: 2, dy: -3 });
      expect(path[1].x).toBe(5);
      expect(path[1].y).toBe(10);
      expect(path[1].handleIn).toEqual({ dx: -1, dy: 2 });
      expect(path[1].handleOut).toBeNull();
    });

    it('returns updated bounding box fields for path shapes', () => {
      const cutout = createCutout({
        shape: 'path',
        x: 5,
        y: 10,
        width: 0,
        depth: 10,
        path: [
          { x: 5, y: 10, handleIn: null, handleOut: null, symmetric: false },
          { x: 5, y: 20, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
      const result = flipCutoutVertical(cutout);
      expect(result.x).toBeDefined();
      expect(result.y).toBeDefined();
      expect(result.width).toBeDefined();
      expect(result.depth).toBeDefined();
    });
  });

  describe('flipSelectionHorizontal', () => {
    it('flips single cutout rotation without repositioning', () => {
      const cutout = createCutout({ id: 'a', x: 10, y: 5, width: 20, depth: 15, rotation: 45 });
      const updates = flipSelectionHorizontal([cutout]);
      expect(updates.get('a')).toEqual({ rotation: 315 });
    });

    it('mirrors multi-selection X positions around group center', () => {
      const a = createCutout({ id: 'a', x: 0, y: 0, width: 10, depth: 10, rotation: 0 });
      const b = createCutout({ id: 'b', x: 30, y: 0, width: 10, depth: 10, rotation: 0 });
      const updates = flipSelectionHorizontal([a, b]);
      // Group bounds: minX=0, maxX=40, center=20
      // a: mirroredX = 2*20 - (0+10) = 30, rotation stays 0
      // b: mirroredX = 2*20 - (30+10) = 0, rotation stays 0
      expect(updates.get('a')).toEqual({ rotation: 0, x: 30 });
      expect(updates.get('b')).toEqual({ rotation: 0, x: 0 });
    });

    it('mirrors a rotated member about its visual silhouette, not its unrotated box', () => {
      // A 20x10 bar turned 90° occupies [5..15] on X; its unrotated box [0..20]
      // would pull the mirror center left and land the pair overlapping.
      const a = createCutout({ id: 'a', x: 0, y: 5, width: 20, depth: 10, rotation: 90 });
      const b = createCutout({ id: 'b', x: 30, y: 5, width: 10, depth: 10, rotation: 0 });
      const updates = flipSelectionHorizontal([a, b]);
      // Visual bounds: [5..40], center 22.5. a's silhouette [5..15] mirrors to
      // [30..40] (x moves by 25); b's [30..40] mirrors to [5..15].
      expect(updates.get('a')?.rotation).toBe(270);
      expect(updates.get('a')?.x).toBeCloseTo(25);
      expect(updates.get('b')?.rotation).toBe(0);
      expect(updates.get('b')?.x).toBeCloseTo(5);
    });

    it('mirrors a repeat by its whole pattern extent', () => {
      const master = createCutout({
        id: 'a',
        x: 0,
        y: 0,
        width: 10,
        depth: 10,
        rotation: 0,
        array: {
          mode: 'grid',
          cols: 2,
          rows: 1,
          pitchX: 20,
          pitchY: 20,
          count: 2,
          radius: 20,
          startAngle: 0,
          rotateToCenter: false,
        },
      });
      const b = createCutout({ id: 'b', x: 50, y: 0, width: 10, depth: 10, rotation: 0 });
      const updates = flipSelectionHorizontal([master, b]);
      // Visual bounds: pattern [0..30] plus b [50..60] → center 30. The whole
      // pattern mirrors to [30..60] (master to 30); b mirrors to [0..10].
      expect(updates.get('a')).toEqual({ rotation: 0, x: 30 });
      expect(updates.get('b')).toEqual({ rotation: 0, x: 0 });
    });

    it('translates path points to match group-mirrored position', () => {
      const pathA = createCutout({
        id: 'a',
        shape: 'path',
        x: 0,
        y: 0,
        width: 10,
        depth: 10,
        path: [
          { x: 0, y: 0, handleIn: null, handleOut: null, symmetric: false },
          { x: 10, y: 10, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
      const pathB = createCutout({
        id: 'b',
        shape: 'path',
        x: 30,
        y: 0,
        width: 10,
        depth: 10,
        path: [
          { x: 30, y: 0, handleIn: null, handleOut: null, symmetric: false },
          { x: 40, y: 10, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
      const updates = flipSelectionHorizontal([pathA, pathB]);
      // Group bounds: minX=0, maxX=40, center=20
      // pathA: mirroredX = 2*20 - (0+10) = 30 → path points must be at ~30-40
      const patchA = updates.get('a') as Partial<Cutout>;
      expect(patchA.x).toBe(30);
      expect(patchA.path).toBeDefined();
      const pathAPoints = patchA.path as PathPoint[];
      expect(pathAPoints[0].x).toBeCloseTo(40);
      expect(pathAPoints[1].x).toBeCloseTo(30);
    });
  });

  describe('flipSelectionVertical', () => {
    it('flips single cutout rotation without repositioning', () => {
      const cutout = createCutout({ id: 'a', x: 10, y: 5, width: 20, depth: 15, rotation: 0 });
      const updates = flipSelectionVertical([cutout]);
      expect(updates.get('a')).toEqual({ rotation: 180 });
    });

    it('mirrors multi-selection Y positions around group center', () => {
      const a = createCutout({ id: 'a', x: 0, y: 0, width: 10, depth: 10, rotation: 0 });
      const b = createCutout({ id: 'b', x: 0, y: 30, width: 10, depth: 10, rotation: 0 });
      const updates = flipSelectionVertical([a, b]);
      // Group bounds: minY=0, maxY=40, center=20
      // a: mirroredY = 2*20 - (0+10) = 30, rotation → 180
      // b: mirroredY = 2*20 - (30+10) = 0, rotation → 180
      expect(updates.get('a')).toEqual({ rotation: 180, y: 30 });
      expect(updates.get('b')).toEqual({ rotation: 180, y: 0 });
    });

    it('translates path points to match group-mirrored position', () => {
      const pathA = createCutout({
        id: 'a',
        shape: 'path',
        x: 0,
        y: 0,
        width: 10,
        depth: 10,
        path: [
          { x: 0, y: 0, handleIn: null, handleOut: null, symmetric: false },
          { x: 10, y: 10, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
      const pathB = createCutout({
        id: 'b',
        shape: 'path',
        x: 0,
        y: 30,
        width: 10,
        depth: 10,
        path: [
          { x: 0, y: 30, handleIn: null, handleOut: null, symmetric: false },
          { x: 10, y: 40, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
      const updates = flipSelectionVertical([pathA, pathB]);
      // Group bounds: minY=0, maxY=40, center=20
      // pathA: mirroredY = 2*20 - (0+10) = 30 → path points must be at ~30-40
      const patchA = updates.get('a') as Partial<Cutout>;
      expect(patchA.y).toBe(30);
      expect(patchA.path).toBeDefined();
      const pathAPoints = patchA.path as PathPoint[];
      expect(pathAPoints[0].y).toBeCloseTo(40);
      expect(pathAPoints[1].y).toBeCloseTo(30);
    });
  });

  describe('rectFitsInMask', () => {
    // Default cell size: square 21mm cells (matches 42mm grid unit, 2 cells/unit)
    const CELL = { cellMmX: 21, cellMmY: 21 };
    // Mask helper: fill from a 2D array of 0/1 rows, read top-to-bottom so tests
    // read naturally. cellMask rows run bottom→top (grid origin), so flip on build.
    const makeMask = (rows: ReadonlyArray<ReadonlyArray<0 | 1>>): CellMask => {
      const rowCount = rows.length;
      const colCount = rows[0].length;
      const cells: Array<0 | 1> = new Array<0 | 1>(rowCount * colCount).fill(0);
      for (let r = 0; r < rowCount; r++) {
        const sourceRow = rows[rowCount - 1 - r];
        for (let c = 0; c < colCount; c++) {
          cells[r * colCount + c] = sourceRow[c];
        }
      }
      return { cols: colCount, rows: rowCount, cells };
    };

    it('accepts a rect entirely inside a fully filled mask', () => {
      // 2x2 grid unit bin = 4x4 mask cells
      const fullMask = makeMask([
        [1, 1, 1, 1],
        [1, 1, 1, 1],
        [1, 1, 1, 1],
        [1, 1, 1, 1],
      ]);
      expect(rectFitsInMask(fullMask, 20, 20, 30, 30, CELL)).toBe(true);
    });

    it('rejects a rect that extends beyond the mask bounds', () => {
      const fullMask = makeMask([
        [1, 1],
        [1, 1],
      ]);
      // 1x1 bin = 2x2 cells = 42mm. A rect at 40mm spanning 10mm exits the mask.
      expect(rectFitsInMask(fullMask, 40, 0, 10, 10, CELL)).toBe(false);
    });

    it('rejects a rect straddling an unfilled notch in an L-shape', () => {
      // L-shape: 2x2 units, top-right unit (2 cells wide) empty.
      const lMask = makeMask([
        [1, 1, 0, 0],
        [1, 1, 0, 0],
        [1, 1, 1, 1],
        [1, 1, 1, 1],
      ]);
      // Rect in the notch area: top-right 1u × 1u region = x=42-84, y=42-84
      expect(rectFitsInMask(lMask, 42, 42, 42, 42, CELL)).toBe(false);
    });

    it('accepts a rect flush against a filled region in an L-shape', () => {
      const lMask = makeMask([
        [1, 1, 0, 0],
        [1, 1, 0, 0],
        [1, 1, 1, 1],
        [1, 1, 1, 1],
      ]);
      // Bottom-left 2u × 2u is fully filled → rect inside it should fit
      expect(rectFitsInMask(lMask, 5, 5, 30, 30, CELL)).toBe(true);
    });

    it('accepts a rect exactly spanning a filled region edge-to-edge', () => {
      const lMask = makeMask([
        [1, 1, 0, 0],
        [1, 1, 0, 0],
        [1, 1, 1, 1],
        [1, 1, 1, 1],
      ]);
      // Bottom 2 rows span full 4 cells wide × 2 cells tall (= 84 × 42 mm)
      expect(rectFitsInMask(lMask, 0, 0, 84, 42, CELL)).toBe(true);
    });

    it('tolerates sub-epsilon floating-point slack at cell boundaries', () => {
      // 2x2 cells = 42x42 mm. A rect snapped to the exact right edge with tiny
      // overshoot (42 + sub-epsilon) is accepted; normal float noise won't trip it.
      const fullMask = makeMask([
        [1, 1],
        [1, 1],
      ]);
      expect(rectFitsInMask(fullMask, 0, 0, 42 + 0.005, 21, CELL)).toBe(true);
    });

    it('honours a non-default cell size', () => {
      const fullMask = makeMask([
        [1, 1, 1, 1],
        [1, 1, 1, 1],
      ]);
      // 15 mm cells → mask is 2x4 cells = 60x30 mm.
      const smallCell = { cellMmX: 15, cellMmY: 15 };
      expect(rectFitsInMask(fullMask, 0, 0, 60, 30, smallCell)).toBe(true);
      expect(rectFitsInMask(fullMask, 0, 0, 65, 30, smallCell)).toBe(false);
    });

    it('handles non-square cells (X and Y differ on non-square bins)', () => {
      // 2-wide × 4-deep bin with a notch on the right half of the top row.
      const mask = makeMask([
        [1, 1, 0, 0],
        [1, 1, 1, 1],
        [1, 1, 1, 1],
        [1, 1, 1, 1],
      ]);
      // Imagine binWidth=84, binDepth=168 → cellMmX=21, cellMmY=42.
      // A 40×40 mm rect at (48, 130) overlaps col 2..3 × row 3 (notch) — reject.
      const asymmetric = { cellMmX: 21, cellMmY: 42 };
      expect(rectFitsInMask(mask, 48, 130, 40, 30, asymmetric)).toBe(false);
      // Same rect moved into the filled left half (x=0) fits.
      expect(rectFitsInMask(mask, 0, 130, 40, 30, asymmetric)).toBe(true);
    });

    it('rejects a rect with negative origin', () => {
      const fullMask = makeMask([[1]]);
      expect(rectFitsInMask(fullMask, -5, 0, 10, 10, CELL)).toBe(false);
    });
  });

  describe('getRotatedBounds of a path', () => {
    it('measures a rotated path clockwise, matching the renderer', () => {
      // Asymmetric right triangle, vertex bounds [0..20]x[0..10], center (10,5).
      // Stored rotation is clockwise-positive, so at 45° the wide leg swings
      // DOWN: maxX = 10 + 5·sin45, maxY = 5 + 15·sin45. The CCW mirror would
      // read maxX = 10 + 15·sin45 instead and misplace the footprint.
      const tri = createCutout({
        shape: 'path',
        rotation: 45,
        path: [
          { x: 0, y: 0, handleIn: null, handleOut: null, symmetric: false },
          { x: 20, y: 0, handleIn: null, handleOut: null, symmetric: false },
          { x: 0, y: 10, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
      const b = getRotatedBounds(tri);
      const s = Math.SQRT1_2;
      expect(b.maxX).toBeCloseTo(10 + 5 * s, 4);
      expect(b.maxY).toBeCloseTo(5 + 15 * s, 4);
      expect(b.minX).toBeCloseTo(10 - 15 * s, 4);
      expect(b.minY).toBeCloseTo(5 - 15 * s, 4);
    });
  });

  describe('cutoutFitsInMask', () => {
    const CELL = { cellMmX: 21, cellMmY: 21 };
    const lMask: CellMask = {
      cols: 4,
      rows: 4,
      // Rows bottom→top. Top two rows have right half empty (L-shape notch).
      cells: [
        1,
        1,
        1,
        1, // row 0 (bottom)
        1,
        1,
        1,
        1, // row 1
        1,
        1,
        0,
        0, // row 2
        1,
        1,
        0,
        0, // row 3 (top)
      ],
    };

    it('accepts a rectangle cutout in the filled region', () => {
      const cutout = createCutout({ x: 10, y: 10, width: 30, depth: 30 });
      expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(true);
    });

    it('rejects a rectangle cutout in the notch', () => {
      const cutout = createCutout({ x: 50, y: 50, width: 30, depth: 30 });
      expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(false);
    });

    it('uses rotated AABB for rotated cutouts', () => {
      // A 30x30 square rotated 45° has an AABB ~42x42 mm (30*sqrt(2)).
      // Centered at (42, 42), so the AABB extends to ~63, reaching into the notch.
      const cutout = createCutout({ x: 27, y: 27, width: 30, depth: 30, rotation: 45 });
      expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(false);
    });

    it('uses path bounds for path cutouts', () => {
      const path: PathPoint[] = [
        { x: 10, y: 10, handleIn: null, handleOut: null, symmetric: false },
        { x: 40, y: 10, handleIn: null, handleOut: null, symmetric: false },
        { x: 40, y: 40, handleIn: null, handleOut: null, symmetric: false },
        { x: 10, y: 40, handleIn: null, handleOut: null, symmetric: false },
      ];
      const cutout = createCutout({
        shape: 'path',
        x: 10,
        y: 10,
        width: 30,
        depth: 30,
        path,
      });
      expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(true);
    });

    it('rejects a path cutout whose bounds overhang the notch', () => {
      const path: PathPoint[] = [
        { x: 50, y: 50, handleIn: null, handleOut: null, symmetric: false },
        { x: 80, y: 50, handleIn: null, handleOut: null, symmetric: false },
        { x: 80, y: 80, handleIn: null, handleOut: null, symmetric: false },
        { x: 50, y: 80, handleIn: null, handleOut: null, symmetric: false },
      ];
      const cutout = createCutout({
        shape: 'path',
        x: 50,
        y: 50,
        width: 30,
        depth: 30,
        path,
      });
      expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(false);
    });

    // Issue: the bounding box of a concave cutout spans the board's notch
    // even when every point of the outline sits on filled cells.
    describe('concave outlines on a concave board', () => {
      const pathPoint = (x: number, y: number): PathPoint => ({
        x,
        y,
        handleIn: null,
        handleOut: null,
        symmetric: false,
      });

      /** L-shaped path filling the same three quadrants the L-mask fills. */
      const lPath: PathPoint[] = [
        pathPoint(2, 2),
        pathPoint(82, 2),
        pathPoint(82, 40),
        pathPoint(40, 40),
        pathPoint(40, 82),
        pathPoint(2, 82),
      ];

      it('accepts an L-shaped path nested in the L-shaped board', () => {
        const cutout = createCutout({
          shape: 'path',
          x: 2,
          y: 2,
          width: 80,
          depth: 80,
          path: lPath,
        });
        // Its box spans x 2–82, y 2–82 — straight across the notch.
        expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(true);
      });

      it('still rejects the same path once an arm reaches into the notch', () => {
        const intoNotch = lPath.map((p) => pathPoint(p.x + 4, p.y + 4));
        const cutout = createCutout({
          shape: 'path',
          x: 6,
          y: 6,
          width: 80,
          depth: 80,
          path: intoNotch,
        });
        expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(false);
      });

      it('accepts a circle whose corner-straddling box overhangs the notch', () => {
        // Centered at (34, 34) with r=10: the box reaches (44, 44) past the
        // notch corner at (42, 42), but that corner is 11.3mm out — clear of
        // the rim, so no part of the disc is actually off the board.
        const cutout = createCutout({ shape: 'circle', x: 24, y: 24, width: 20, depth: 20 });
        expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(true);
      });

      it('rejects a circle that genuinely reaches into the notch', () => {
        // Centered at (36, 36) with r=20 — the notch corner is 8.5mm out, well
        // inside the disc.
        const cutout = createCutout({ shape: 'circle', x: 16, y: 16, width: 40, depth: 40 });
        expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(false);
      });

      it('validates a mesh imprint by its silhouette when the asset is supplied', () => {
        const assets = {
          m1: {
            name: 'tool',
            data: '',
            triangleCount: 0,
            sizeMm: { x: 80, y: 80, z: 5 },
            outlines: [
              [
                { x: 0, y: 0 },
                { x: 80, y: 0 },
                { x: 80, y: 38 },
                { x: 38, y: 38 },
                { x: 38, y: 80 },
                { x: 0, y: 80 },
              ],
            ],
          },
        };
        const cutout = createCutout({
          shape: 'mesh',
          meshId: 'm1',
          x: 2,
          y: 2,
          width: 80,
          depth: 80,
        });
        expect(cutoutFitsInMask(cutout, lMask, CELL, assets)).toBe(true);
        // Without the asset there is no silhouette to vouch for, so the
        // footprint box decides — and it straddles the notch.
        expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(false);
      });

      it('rejects an outline that escapes the board entirely', () => {
        const outside = lPath.map((p) => pathPoint(p.x + 200, p.y));
        const cutout = createCutout({
          shape: 'path',
          x: 202,
          y: 2,
          width: 80,
          depth: 80,
          path: outside,
        });
        expect(cutoutFitsInMask(cutout, lMask, CELL)).toBe(false);
      });
    });
  });
});

describe('legacy arrange helpers are group-aware (#3468)', () => {
  it('distributeHorizontally counts a group as one unit', () => {
    const cutouts = [
      createCutout({ id: 'left', x: 0, width: 10 }),
      createCutout({ id: 'ga', groupId: 'g1', x: 40, width: 10 }),
      createCutout({ id: 'gb', groupId: 'g1', x: 60, width: 10 }),
      createCutout({ id: 'right', x: 200, width: 10 }),
    ];

    const result = distributeHorizontally(cutouts, 300);

    // Members keep their 20mm offset, so the group stays intact.
    expect(result.gb.x - result.ga.x).toBe(20);
    // Extremes hold their positions.
    expect(result.left.x).toBe(0);
    expect(result.right.x).toBe(200);
  });

  it('distributeHorizontally is a no-op below three units', () => {
    const cutouts = [
      createCutout({ id: 'a', groupId: 'g1', x: 0 }),
      createCutout({ id: 'b', groupId: 'g1', x: 20 }),
      createCutout({ id: 'c', x: 100 }),
    ];

    expect(distributeHorizontally(cutouts, 300)).toEqual({});
  });

  it('distributeVertically keeps group members rigid', () => {
    const cutouts = [
      createCutout({ id: 'low', y: 0, depth: 10 }),
      createCutout({ id: 'ga', groupId: 'g1', y: 40, depth: 10 }),
      createCutout({ id: 'gb', groupId: 'g1', y: 60, depth: 10 }),
      createCutout({ id: 'high', y: 200, depth: 10 }),
    ];

    const result = distributeVertically(cutouts, 300);

    expect(result.gb.y - result.ga.y).toBe(20);
  });

  it('distribute leaves a locked unit where it is', () => {
    const cutouts = [
      createCutout({ id: 'left', x: 0, width: 10 }),
      createCutout({ id: 'mid', x: 40, width: 10, locked: true }),
      createCutout({ id: 'right', x: 200, width: 10 }),
    ];

    expect(distributeHorizontally(cutouts, 300).mid).toBeUndefined();
  });

  it('centerInBin translates the whole selection by one delta', () => {
    const cutouts = [
      createCutout({ id: 'ga', groupId: 'g1', x: 0, y: 0, width: 20, depth: 20 }),
      createCutout({ id: 'gb', groupId: 'g1', x: 30, y: 0, width: 20, depth: 20 }),
    ];

    const result = centerInBin(cutouts, 100, 100);

    // Selection spans 0..50 wide, so both shift by (100 - 50) / 2 = 25.
    expect(result.ga).toEqual({ x: 25, y: 40 });
    expect(result.gb).toEqual({ x: 55, y: 40 });
  });

  it('centerInBin leaves a locked unit behind', () => {
    const cutouts = [
      createCutout({ id: 'a', x: 0, y: 0, width: 20, depth: 20 }),
      createCutout({ id: 'b', x: 30, y: 0, width: 20, depth: 20, locked: true }),
    ];

    const result = centerInBin(cutouts, 100, 100);

    expect(result.a).toBeDefined();
    expect(result.b).toBeUndefined();
  });
});
