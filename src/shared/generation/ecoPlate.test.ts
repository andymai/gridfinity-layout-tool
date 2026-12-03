import { describe, expect, it } from 'vitest';
import { mm } from '@/core/types';
import type { ScrewHoleParams } from '@/core/types/baseplate';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { frameCells } from './cellDecomposition';
import {
  ecoJointCutouts,
  ecoKeepOuts,
  ecoMagnetKeepOuts,
  ecoScrewKeepOuts,
  ecoSeamKeepOuts,
  marginSeamConnectorSites,
  splitSeamCenterSites,
  type EcoJointCutout,
  type EcoKeepOut,
} from './ecoPlate';
import { MAGNET_CHAMFER_MM } from './magnetHoleStyle';
import { planMountMagnets } from './mountMagnetPlan';
import { planBaseplateScrewHoles, screwPlacementFor } from './screwHolePlacement';
import { SCREW_MARGIN_MIN_WALL_MM } from './screwHolePlan';

const plate = (overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams => ({
  width: 2,
  depth: 2,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  ...overrides,
});

describe('ecoJointCutouts', () => {
  it('relieves internal and exterior joints while leaving their corner ends intact', () => {
    const cutouts = ecoJointCutouts(plate());
    expect(cutouts).toHaveLength(12);
    expect(cutouts).toContainEqual({ x: 0, y: -21, width: 7, depth: 25.2 });
    expect(cutouts).toContainEqual({ x: -42, y: 21, width: 7, depth: 25.2 });
    expect(cutouts).toContainEqual({ x: 21, y: 42, width: 25.2, depth: 7 });
  });

  it('relieves the cell edges beside wide padding and leaves a solid strip outside', () => {
    const cutouts = ecoJointCutouts(plate({ paddingLeft: 10, paddingBack: 10 }));
    expect(cutouts).toHaveLength(12);
    expect(cutouts).toContainEqual({ x: -42, y: 21, width: 7, depth: 25.2 });
    expect(cutouts).toContainEqual({ x: 21, y: 42, width: 25.2, depth: 7 });
  });

  it('runs the relief out through padding too narrow to stand beside it', () => {
    const cutouts = ecoJointCutouts(plate({ paddingLeft: 3, paddingBack: 5.4 }));
    expect(cutouts).toContainEqual({ x: -43.5, y: 21, width: 10, depth: 25.2 });
    const back = cutouts.find((slot) => slot.x === 21 && slot.y > 42);
    expect(back?.y).toBeCloseTo(44.7);
    expect(back?.depth).toBeCloseTo(12.4);
  });

  const screwPlate = (padding: number, screwHoles: ScrewHoleParams): ResolvedBaseplateParams =>
    plate({
      width: 1,
      depth: 1,
      paddingLeft: padding,
      paddingRight: padding,
      paddingFront: padding,
      paddingBack: padding,
      screwHoles,
    });
  const expectClear = (cutouts: EcoJointCutout[], keepOuts: EcoKeepOut[]): void => {
    for (const slot of cutouts) {
      for (const keepOut of keepOuts) {
        const dx = Math.max(Math.abs(keepOut.x - slot.x) - slot.width / 2, 0);
        const dy = Math.max(Math.abs(keepOut.y - slot.y) - slot.depth / 2, 0);
        expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(keepOut.radius - 1e-9);
      }
    }
  };

  it('keeps a padding notch out of the wall around a margin screw seat', () => {
    const screwHoles: ScrewHoleParams = {
      enabled: true,
      diameter: mm(3.4),
      headStyle: 'countersink',
      headDiameter: mm(6),
      screwsPerPiece: 8,
    };
    const params = screwPlate(10, screwHoles);
    const holes = planBaseplateScrewHoles(
      screwHoles,
      params,
      screwPlacementFor(screwHoles, params)
    );
    expect(holes.some((hole) => hole.site === 'margin' && hole.x === 0)).toBe(true);
    const keepOuts = ecoScrewKeepOuts(holes, screwHoles);
    const cutouts = ecoJointCutouts(params, [], keepOuts);

    expectClear(cutouts, keepOuts);
    const back = cutouts.find((slot) => slot.x === 0 && slot.y > 0);
    expect(back).toEqual({ x: 0, y: 19.25, width: 25.2, depth: 3.5 });
  });

  it('trims a padding notch, keeping it, when the keep-out is inside the cell', () => {
    const cutouts = ecoJointCutouts(
      plate({ paddingLeft: 10 }),
      [],
      [{ x: -34, y: 34, radius: 5.25 }]
    );
    const notch = cutouts.find((slot) => slot.x === -42 && slot.y === 21);
    expect(notch?.width).toBe(7);
    expect(notch?.depth).toBeLessThan(25.2);
  });

  it('sizes a screw keep-out from its shaft when the shaft is wider than the head', () => {
    const screwHoles: ScrewHoleParams = {
      enabled: true,
      diameter: mm(8),
      headStyle: 'countersink',
      headDiameter: mm(3),
      screwsPerPiece: 8,
    };
    const params = screwPlate(14, screwHoles);
    const holes = planBaseplateScrewHoles(
      screwHoles,
      params,
      screwPlacementFor(screwHoles, params)
    );
    const keepOuts = ecoScrewKeepOuts(holes, screwHoles);
    expect(keepOuts[0]?.radius).toBeCloseTo(4 + SCREW_MARGIN_MIN_WALL_MM);
    expectClear(ecoJointCutouts(params, [], keepOuts), keepOuts);
  });

  it('widens a chamfered magnet keep-out to the mouth of its pocket', () => {
    const keepOuts = ecoMagnetKeepOuts({ chamfered: [[1, 2]], plain: [[3, 4]] }, 6.5);
    expect(keepOuts).toEqual([
      { x: 3, y: 4, radius: 3.25 + SCREW_MARGIN_MIN_WALL_MM },
      { x: 1, y: 2, radius: 3.25 + MAGNET_CHAMFER_MM + SCREW_MARGIN_MIN_WALL_MM },
    ]);
  });

  it('trims reliefs clear of mount magnets at the junctions beside half-width cells', () => {
    const params = plate({ width: 3, depth: 2.5 });
    const magnets = planMountMagnets(
      { enabled: true, diameter: mm(6.5), depth: mm(2.5) },
      3,
      2.5,
      4.65,
      4.65,
      { gridUnitMm: 42, fractionalEdgeX: 'end', fractionalEdgeY: 'end' }
    );
    expect(magnets.length).toBeGreaterThan(0);
    const keepOuts = ecoKeepOuts(magnets, 6.5);
    const kept = ecoJointCutouts(params, [], keepOuts);
    expect(kept).not.toEqual(ecoJointCutouts(params));
    expectClear(kept, keepOuts);
  });

  it('shortens a joint relief from both ends until a keep-out near its end clears', () => {
    const cutouts = ecoJointCutouts(plate(), [], [{ x: 0, y: -12, radius: 4 }]);
    expect(cutouts).toHaveLength(12);
    expect(cutouts).toContainEqual({ x: 0, y: -21, width: 7, depth: 10 });
  });

  it('drops a joint relief that a keep-out sits in the middle of', () => {
    const cutouts = ecoJointCutouts(plate(), [], [{ x: 0, y: -21, radius: 4 }]);
    expect(cutouts).toHaveLength(11);
    expect(cutouts.some((slot) => slot.x === 0 && slot.y === -21)).toBe(false);
  });

  it('relieves a single cell frame including split join edges', () => {
    expect(ecoJointCutouts(plate({ width: 1, depth: 1 }))).toHaveLength(4);
    expect(
      ecoJointCutouts(
        plate({
          width: 1,
          depth: 1,
          edges: { left: 'join', right: 'join', front: 'join', back: 'join' },
        })
      )
    ).toHaveLength(4);
    expect(
      ecoJointCutouts(
        plate({
          width: 1,
          depth: 1,
          connectorNubs: true,
          connectorSlotsAllEdges: true,
          edges: { left: 'join', right: 'join', front: 'join', back: 'join' },
        })
      )
    ).toHaveLength(4);
  });

  it('relieves half-width cells while keeping a post at each end', () => {
    const cutouts = ecoJointCutouts(plate({ width: 2, depth: 0.5 }));
    expect(cutouts.find((slot) => slot.x === 0 && slot.y === 0)?.width).toBeCloseTo(3.57);
    expect(cutouts).toContainEqual({ x: -21, y: -10.5, width: 25.2, depth: 7 });
  });

  it('relieves tiled margin walls and the join with the nominal grid only once', () => {
    const params = plate({ paddingLeft: 21, overTile: true, overTileHalfGrid: true });
    const margin = frameCells(
      params.width,
      params.depth,
      { left: 21, right: 0, front: 0, back: 0 },
      42,
      8,
      true
    );
    const cutouts = ecoJointCutouts(params, margin);
    expect(cutouts.find((slot) => slot.x === -42 && slot.y === -21)?.width).toBeCloseTo(3.57);
    expect(cutouts.find((slot) => slot.x === -63 && slot.y === 21)?.width).toBeCloseTo(3.57);
    expect(cutouts.find((slot) => slot.x === -52.5 && slot.y === 0)?.depth).toBeCloseTo(3.57);
    expect(cutouts.filter((slot) => slot.x === -42 && slot.y === -21)).toHaveLength(1);
  });

  it('keeps material at tiled margin corners and narrows shared cuts beside small cells', () => {
    const cornerMargin = frameCells(1, 1, { left: 21, right: 0, front: 21, back: 0 }, 42, 8, true);
    const cornerCuts = ecoJointCutouts(
      plate({ width: 1, depth: 1, paddingLeft: 21, paddingFront: 21 }),
      cornerMargin
    );
    const outerVertical = cornerCuts.find((slot) => slot.x === -42 && slot.y === -31.5);
    const outerHorizontal = cornerCuts.find((slot) => slot.x === -31.5 && slot.y === -42);
    expect(outerVertical?.width).toBeCloseTo(3.57);
    expect(outerHorizontal?.depth).toBeCloseTo(3.57);
    const cornerReserve = (21 - (outerVertical?.depth ?? 21) - (outerHorizontal?.depth ?? 21)) / 2;
    expect(cornerReserve).toBeGreaterThan(2);

    const unevenMargin = frameCells(1, 1, { left: 30, right: 0, front: 0, back: 0 }, 42, 8, true);
    const shared = ecoJointCutouts(
      plate({ width: 1, depth: 1, paddingLeft: 30 }),
      unevenMargin
    ).filter((slot) => slot.x === -42 && slot.y === 0 && slot.width < slot.depth);
    expect(shared).toHaveLength(1);
    expect(shared[0].width).toBe(2);
  });

  it('places the relieved joint on the selected side of a fractional column', () => {
    const atStart = ecoJointCutouts(plate({ width: 1.5, depth: 1, fractionalEdgeX: 'start' }));
    const atEnd = ecoJointCutouts(plate({ width: 1.5, depth: 1, fractionalEdgeX: 'end' }));
    expect(atStart.some((slot) => slot.x === -10.5 && slot.width === 7)).toBe(true);
    expect(atEnd.some((slot) => slot.x === 10.5 && slot.width === 7)).toBe(true);
  });
});

describe('splitSeamCenterSites', () => {
  const joinX = { left: 'join', right: 'join', front: 'exterior', back: 'exterior' } as const;
  const oneDeep = (overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams =>
    plate({ width: 4, depth: 1, connectorNubs: true, edges: joinX, ecoPlate: true, ...overrides });

  it('marks the middle of each seam one cell long', () => {
    expect(splitSeamCenterSites(oneDeep())).toEqual([
      { x: -84, y: 0 },
      { x: 84, y: 0 },
    ]);
    expect(splitSeamCenterSites(oneDeep({ depth: 0.5, connectorStyle: 'puzzle' }))).toHaveLength(2);
  });

  it('marks nothing where the seam has a boundary, the style is seated, or no connector is cut', () => {
    expect(splitSeamCenterSites(oneDeep({ depth: 2 }))).toEqual([]);
    expect(splitSeamCenterSites(oneDeep({ connectorStyle: 'dovetailKey' }))).toEqual([]);
    expect(splitSeamCenterSites(oneDeep({ connectorNubs: false }))).toEqual([]);
    expect(splitSeamCenterSites(oneDeep({ connectorFilter: { right: [] } }))).toEqual([
      { x: -84, y: 0 },
    ]);
  });

  it('drops the seam relief on that cell', () => {
    const params = oneDeep();
    const onSeam = (slots: readonly EcoJointCutout[]): number =>
      slots.filter((slot) => Math.abs(Math.abs(slot.x) - 84) < 1e-6).length;
    expect(onSeam(ecoJointCutouts(params))).toBe(2);
    expect(onSeam(ecoJointCutouts(params, [], ecoSeamKeepOuts(splitSeamCenterSites(params))))).toBe(
      0
    );
  });
});

describe('marginSeamConnectorSites', () => {
  const seamBack = {
    left: 'exterior',
    right: 'exterior',
    front: 'exterior',
    back: 'marginSeam',
  } as const;

  it('puts one tongue site on each cell center of a seam wall', () => {
    const sites = marginSeamConnectorSites(
      plate({ width: 2.5, connectorStyle: 'puzzle', edges: seamBack })
    );
    expect(sites).toEqual([
      { x: -31.5, y: 42 },
      { x: 10.5, y: 42 },
      { x: 42, y: 42 },
    ]);
  });

  it('puts keyed sites on the interior cell boundaries', () => {
    const sites = marginSeamConnectorSites(
      plate({ width: 2.5, connectorStyle: 'dovetailKey', edges: seamBack })
    );
    expect(sites).toEqual([
      { x: -10.5, y: 42 },
      { x: 31.5, y: 42 },
    ]);
  });

  it('has none without a seam edge or for a style with no seam form', () => {
    expect(marginSeamConnectorSites(plate({ connectorStyle: 'puzzle' }))).toEqual([]);
    expect(
      marginSeamConnectorSites(plate({ connectorStyle: 'snapClip', edges: seamBack }))
    ).toEqual([]);
  });

  it('drops the seam relief at a tongue on the cell center', () => {
    const params = plate({ width: 2.5, connectorStyle: 'puzzle', edges: seamBack });
    const onSeam = (slots: readonly EcoJointCutout[]): EcoJointCutout[] =>
      slots.filter((slot) => slot.y === 42);
    expect(onSeam(ecoJointCutouts(params))).toHaveLength(3);
    const kept = ecoJointCutouts(params, [], ecoSeamKeepOuts(marginSeamConnectorSites(params)));
    expect(onSeam(kept)).toEqual([]);
  });
});
