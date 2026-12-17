import { describe, expect, it } from 'vitest';
import {
  compartmentCavity,
  compartmentCavityExact,
  minUniformCavity,
  solveCountForMinCavity,
  compartmentAt,
  shownCompartmentIds,
} from './compartmentDimensions';
import { createUniformGrid, mergeCells } from './compartments';
import type { CompartmentConfig } from '../types';
import { cutInterior } from '@/test/cutInterior';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import type { DividedInterior } from '@/shared/utils/compartmentCavities';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';

describe('minUniformCavity', () => {
  it('returns the full interior for a single cell', () => {
    expect(minUniformCavity(100, 1, 1.2)).toBe(100);
  });

  it('subtracts a half wall per cell for a two-way split (both edges)', () => {
    // 2 cells: pitch 50, each loses half the single divider -> 50 - 0.6 = 49.4
    expect(minUniformCavity(100, 2, 1.2)).toBeCloseTo(49.4, 6);
  });

  it('uses the interior cell (full wall) as the minimum for 3+ cells', () => {
    // 4 cells: pitch 25, interior cell loses a full wall -> 25 - 1.2 = 23.8
    expect(minUniformCavity(100, 4, 1.2)).toBeCloseTo(23.8, 6);
  });
});

describe('solveCountForMinCavity', () => {
  it('packs as many compartments as fit while keeping each >= target', () => {
    // interior 100, t=1.2: min cavity by count -> 1:100, 2:49.4, 3:32.1, 4:23.8.
    // target 30 -> largest count with min >= 30 is 3 (32.1), since 4 (23.8) < 30.
    expect(solveCountForMinCavity(100, 1.2, 30, 1, 12)).toBe(3);
  });

  it('rounds DOWN the count rather than ever going below target', () => {
    // interior 81, t=1.2: 2 -> 39.9 (< 40). So target 40 -> only count 1 fits.
    expect(solveCountForMinCavity(81, 1.2, 40, 1, 12)).toBe(1);
  });

  it('falls back to the minimum count when the target exceeds the interior', () => {
    expect(solveCountForMinCavity(100, 1.2, 500, 1, 12)).toBe(1);
  });

  it('respects the maximum count for tiny targets', () => {
    // target 1mm fits far more than 12; clamp to maxCount.
    expect(solveCountForMinCavity(100, 0, 1, 1, 12)).toBe(12);
  });
});

describe('compartmentCavity', () => {
  it('reports the full interior for a 1×1 grid', () => {
    const config = createUniformGrid(1, 1, 1.2);
    const cavity = compartmentCavity(config, 0, 100, 80);
    expect(cavity).toEqual({
      id: 0,
      width: 100,
      depth: 80,
      xMin: -50,
      xMax: 50,
      yMin: -40,
      yMax: 40,
      minCol: 0,
      maxCol: 0,
      minRow: 0,
      maxRow: 0,
    });
  });

  it('insets half a wall only on interior edges (generator model)', () => {
    // 4 cols, innerW 100, t 1.2 -> cellW 25, half 0.6.
    // Edge cell 0: inset only on its right (interior) side -> width 25 - 0.6 = 24.4.
    const config = createUniformGrid(4, 1, 1.2);
    const edge = compartmentCavity(config, 0, 100, 80);
    expect(edge?.width).toBeCloseTo(24.4, 6);
    // Interior cell 1: inset on both sides -> 25 - 1.2 = 23.8.
    const interior = compartmentCavity(config, 1, 100, 80);
    expect(interior?.width).toBeCloseTo(23.8, 6);
  });

  it('returns null for an absent compartment id', () => {
    const config = createUniformGrid(2, 2, 1.2);
    expect(compartmentCavity(config, 99, 100, 80)).toBeNull();
  });

  it('grows when cells are merged across columns', () => {
    const config = createUniformGrid(4, 1, 1.2);
    // merge the first two columns -> spans cols 0..1 (edge on the left).
    const merged = mergeCells(config, [0, 1]) as CompartmentConfig;
    const cavity = compartmentCavity(merged, 0, 154, 80);
    // cellW 38.5; spans 2 cells from the left wall, inset half (0.6) on the
    // right interior edge only: 2*38.5 - 0.6 = 76.4.
    expect(cavity?.width).toBeCloseTo(76.4, 6);
    expect(cavity?.depth).toBeCloseTo(80, 6);
  });
});

describe('compartmentCavityExact', () => {
  it('gives the opening between angled dividers of the thickness that the part gets', () => {
    const moved = (a: number, b: number, offsetStart: number, offsetEnd: number) => ({
      compartmentA: a,
      compartmentB: b,
      offsetStart,
      offsetEnd,
    });
    const across: CompartmentConfig = {
      ...createUniformGrid(3, 1, 3),
      dividerOverrides: [moved(0, 1, -5, 10), moved(1, 2, 5, -10)],
    };
    const along: CompartmentConfig = {
      ...createUniformGrid(1, 3, 3),
      dividerOverrides: across.dividerOverrides,
    };
    const wider = (3 / 2) * Math.hypot(1, 15 / 40);
    const opening = 30 - 10 - 10 - 2 * wider;
    expect(compartmentCavityExact(across, 1, cutInterior(across, 90, 40))?.width).toBeCloseTo(
      opening,
      9
    );
    expect(compartmentCavityExact(along, 1, cutInterior(along, 40, 90))?.depth).toBeCloseTo(
      opening,
      9
    );
    expect(compartmentCavityExact(across, 0, cutInterior(across, 90, 40))?.width).toBeCloseTo(
      30 - 5 - wider,
      9
    );
    expect(compartmentCavityExact(across, 1, cutInterior(across, 90, 40))?.depth).toBe(40);
  });

  it('follows an angled divider as far as the moved one that it meets', () => {
    const moved = (a: number, b: number, offsetStart: number, offsetEnd: number) => ({
      compartmentA: a,
      compartmentB: b,
      offsetStart,
      offsetEnd,
    });
    const config: CompartmentConfig = {
      ...createUniformGrid(2, 2, 1.2),
      dividerOverrides: [
        moved(0, 1, -5, 5),
        moved(2, 3, 5, 15),
        moved(0, 2, 5, 5),
        moved(1, 3, 5, 5),
      ],
    };
    // The opening ends 4.4 mm behind the middle, where the divider has moved on from its end at 5 mm.
    const left = 4.4 / 2 + 5 + 0.6 * Math.hypot(1, 0.5);
    expect(compartmentCavityExact(config, 1, cutInterior(config, 40, 40))?.width).toBeCloseTo(
      20 - left,
      9
    );
  });

  it('ends at each divider’s own end where a dividing wall stops below the rim', () => {
    const compartments: CompartmentConfig = {
      ...createUniformGrid(2, 2, 1.2),
      dividerOverrides: [
        { compartmentA: 0, compartmentB: 1, offsetStart: -10, offsetEnd: 10 },
        { compartmentA: 0, compartmentB: 2, offsetStart: 10, offsetEnd: 10 },
        { compartmentA: 1, compartmentB: 3, offsetStart: 10, offsetEnd: 10 },
      ],
    };
    const edge = (more: Partial<CompartmentConfig>, extraWallHeightMm?: number): number => {
      const params = {
        ...DEFAULT_BIN_PARAMS,
        width: 3,
        compartments: { ...compartments, ...more },
        extraWallHeightMm,
      };
      const interior = dividedInterior(params);
      return compartmentCavityExact(params.compartments, 1, interior)?.xMin ?? Number.NaN;
    };
    expect(edge({})).toBeCloseTo(15.31, 2);
    expect(edge({ dividerHeight: 6 })).toBeCloseTo(10.6, 9);
    expect(edge({}, 5)).toBeCloseTo(10.6, 9);
    expect(edge({ dividerHeight: 500 })).toBeCloseTo(15.31, 2);
  });

  it('reaches less than half its thickness past the square end of an angled wall', () => {
    const config: CompartmentConfig = {
      ...createUniformGrid(2, 1, 2.4),
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: -20, offsetEnd: 20 }],
    };
    const edges = (id: number, cavities: DividedInterior['cavities']) =>
      compartmentCavityExact(config, id, { innerW: 80, innerD: 40, cavities });
    const face = 1.2 * Math.cos(Math.PI / 4);
    expect(edges(0, null)?.xMax).toBeCloseTo(-20 - face, 9);
    expect(edges(1, null)?.xMin).toBeCloseTo(20 + face, 9);
  });

  it.each([
    ['in one line', 10],
    ['nearly in one line', 9.9],
    ['nearly parallel', 9],
  ])('ends at each divider’s own end where two of them run %s', (_title, offsetEnd) => {
    const config: CompartmentConfig = {
      ...createUniformGrid(2, 2, 1.2),
      dividerOverrides: [
        { compartmentA: 0, compartmentB: 1, offsetStart: -10, offsetEnd },
        { compartmentA: 1, compartmentB: 3, offsetStart: -10, offsetEnd: 10 },
      ],
    };
    const cavity = compartmentCavityExact(config, 1, { innerW: 40, innerD: 40, cavities: null });
    expect(cavity?.xMin).toBeCloseTo(offsetEnd + 0.42, 1);
    // A connecting piece stands at this end, as wide as the wall is thick.
    expect(cavity?.yMax).toBeCloseTo(-10.6, 1);
  });

  it('gives the compartment in the corner of two falling dividers a size too', () => {
    const config: CompartmentConfig = {
      ...createUniformGrid(2, 2, 1.2),
      dividerOverrides: [
        { compartmentA: 0, compartmentB: 1, offsetStart: 10, offsetEnd: -10 },
        { compartmentA: 0, compartmentB: 2, offsetStart: 10, offsetEnd: -10 },
      ],
    };
    const cavity = compartmentCavityExact(config, 0, { innerW: 40, innerD: 40, cavities: null });
    expect(cavity?.width).toBeCloseTo(9.58, 2);
    // A connecting piece stands at the end of the other one.
    expect(cavity?.depth).toBeCloseTo(9.4, 2);
  });

  it('measures one grid anew in a bin of another size', () => {
    const config: CompartmentConfig = {
      ...createUniformGrid(2, 1, 1.2),
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: -2, offsetEnd: 2 }],
    };
    const right = (innerW: number, innerD: number) =>
      compartmentCavityExact(config, 0, { innerW, innerD, cavities: null })?.xMin;
    expect([right(40, 40), right(80, 40), right(40, 40)]).toEqual([-20, -40, -20]);
    const reach = (innerD: number) =>
      compartmentCavityExact(config, 0, { innerW: 40, innerD, cavities: null })?.xMax;
    expect(reach(10)).not.toBe(reach(40));
  });

  it('keeps to the ends of the dividers where each is a wall of its own', () => {
    const config: CompartmentConfig = {
      ...createUniformGrid(2, 2, 1.2),
      cells: [0, 1, 0, 2],
      dividerOverrides: [
        { compartmentA: 0, compartmentB: 1, offsetStart: -5, offsetEnd: -5 },
        { compartmentA: 0, compartmentB: 2, offsetStart: -3, offsetEnd: -3 },
      ],
    };
    expect(compartmentCavityExact(config, 0, cutInterior(config, 40, 40))?.width).toBeCloseTo(
      20 - 5 - 0.6,
      9
    );
    expect(compartmentCavityExact(config, 2, cutInterior(config, 40, 40))?.width).toBeCloseTo(
      20 + 3 - 0.6,
      9
    );
  });
});

describe('compartmentAt', () => {
  // 2 × 2 over 80 × 80 mm: cells 40 mm, walls 1.2 mm on the grid lines.
  const grid = createUniformGrid(2, 2, 1.2);

  it('finds the compartment under a point, and none over a wall', () => {
    expect(compartmentAt(grid, cutInterior(grid, 80, 80), -20, -20)).toBe(0);
    expect(compartmentAt(grid, cutInterior(grid, 80, 80), 20, -20)).toBe(1);
    expect(compartmentAt(grid, cutInterior(grid, 80, 80), 20, 20)).toBe(3);
    expect(compartmentAt(grid, cutInterior(grid, 80, 80), 0, -20)).toBeNull();
  });

  it('follows a moved wall into the next grid cell', () => {
    const moved: CompartmentConfig = {
      ...grid,
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 6, offsetEnd: 6 }],
    };
    expect(compartmentAt(moved, cutInterior(moved, 80, 80), 3, -20)).toBe(0);
    expect(compartmentAt(grid, cutInterior(grid, 80, 80), 3, -20)).toBe(1);
  });

  it('follows an angled wall, right up to it on both sides', () => {
    const angled: CompartmentConfig = {
      ...grid,
      dividerOverrides: [
        { compartmentA: 0, compartmentB: 1, offsetStart: -10, offsetEnd: 10 },
        { compartmentA: 0, compartmentB: 2, offsetStart: 10, offsetEnd: 10 },
        { compartmentA: 1, compartmentB: 3, offsetStart: 10, offsetEnd: 10 },
      ],
    };
    const interior = cutInterior(angled, 80, 80);
    expect(interior.cavities).not.toBeNull();
    const at = (x: number, y: number) => compartmentAt(angled, interior, x, y);
    // At this depth, the wall stands at x = 5.
    expect([at(12, -10), at(6, -10), at(5, -10), at(4, -10)]).toEqual([1, 1, null, 0]);
  });
});

describe('shownCompartmentIds', () => {
  const grid = createUniformGrid(2, 2, 1.2);
  const ui = {
    showAllCompartmentSizes: false,
    pinnedCompartmentId: null,
    pinnedCompartmentCells: null,
    hoveredCompartmentId: null,
  };
  const pinned = (id: number, cells: readonly number[]) => ({
    ...ui,
    hoveredCompartmentId: 2,
    pinnedCompartmentId: id,
    pinnedCompartmentCells: cells,
  });

  it('shows the pinned compartment before the hovered one, and nothing at rest', () => {
    expect(shownCompartmentIds(ui, grid)).toEqual([]);
    expect(shownCompartmentIds({ ...ui, hoveredCompartmentId: 2 }, grid)).toEqual([2]);
    expect(shownCompartmentIds(pinned(1, grid.cells), grid)).toEqual([1]);
  });

  it('drops a pin made on another grid, and shows the hovered compartment again', () => {
    const regrid = createUniformGrid(2, 2, 1.2);
    expect(shownCompartmentIds(pinned(1, grid.cells), regrid)).toEqual([2]);
  });

  it('shows every compartment while Show all sizes is on, and none in a one-compartment bin', () => {
    expect(shownCompartmentIds({ ...ui, showAllCompartmentSizes: true }, grid)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(
      shownCompartmentIds({ ...ui, showAllCompartmentSizes: true }, createUniformGrid(1, 1, 1.2))
    ).toEqual([]);
  });
});
