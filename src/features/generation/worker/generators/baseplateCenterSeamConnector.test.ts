// @vitest-environment node
/**
 * A split seam one cell long takes one integral connector at the middle of its
 * cell (#5476). The neighbour's socket opens to the full cell at the slab top,
 * so there the tongue keeps only the wedge under the socket's 45° taper. These
 * tests mate two real pieces and make sure the joint still works at that site:
 * the pieces seat with clearance, a seated bin does not touch the connector,
 * and the connector keeps most of the hold it has on a cell boundary.
 * A dovetail is a sliding joint, so its hold is the bearing along the seam; a
 * puzzle tongue also catches when the pieces are pulled apart.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { getBounds, intersect, measureVolume, rotate, translate } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { isOk } from '@/core/result';
import { mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { buildFullParams } from '@/features/baseplate/utils/buildFullParams';
import {
  computeBaseplateTiling,
  pieceToBaseplateParams,
} from '@/features/baseplate/utils/splitPlanner';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { buildBaseplateSolid } from './baseplateGenerator';
import { buildSingleCellSocket } from './socketBuilder';
import { CLEARANCE } from './generatorConstants';

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

const GU = 42;
/** A 4-cell-wide plate on this bed splits into two 2-cell pieces with one seam. */
const BED_MM = 100;
/** Far enough that a puzzle head has to catch on the groove's neck. */
const PULL_MM = 0.75;
/** Far enough that a tongue bears on the side of its groove. */
const SHIFT_MM = 0.5;
/** The share of a boundary connector's hold that a center connector must keep. */
const HOLD_FLOOR = 0.65;

interface PlateOptions {
  readonly depth: number;
  readonly stored?: Partial<StoredBaseplateParams>;
  readonly nozzleSizeMm?: number;
  readonly lowProfile?: boolean;
}

function plateParams(o: PlateOptions): ResolvedBaseplateParams {
  const stored = {
    ...DEFAULT_BASEPLATE_PARAMS,
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 0,
    paddingBack: 0,
    connectorNubs: true,
    ...o.stored,
  } as StoredBaseplateParams;
  return buildFullParams(
    stored,
    4,
    o.depth,
    GU,
    'end',
    'end',
    o.nozzleSizeMm ?? 0.4,
    undefined,
    undefined,
    GU,
    0,
    0,
    o.lowProfile
  );
}

const vol = (s: Shape3D): number => {
  const r = measureVolume(s);
  if (!isOk(r)) throw new Error('measureVolume failed');
  return r.value;
};

// An empty intersection is an ok result of volume 0, so a failed boolean throws
// rather than read as clearance.
const overlap = (a: Shape3D, b: Shape3D): number => {
  const r = intersect(a, b);
  if (!isOk(r)) throw new Error('intersect failed');
  const v = vol(r.value);
  r.value.delete();
  return v;
};

interface Joint {
  readonly left: Shape3D;
  readonly right: Shape3D;
  /** World X of the seam between them. */
  readonly seamX: number;
  readonly cellDepthMm: number;
}

/** The two pieces of the plate, each placed where the assembled plate has it. */
function buildJoint(params: ResolvedBaseplateParams): Joint {
  const tiling = computeBaseplateTiling(params, BED_MM);
  expect(tiling.pieces.map((p) => p.label)).toEqual(['A1', 'B1']);
  const totalW = tiling.totalWidthUnits * GU;
  const totalD = tiling.totalDepthUnits * GU;
  const [left, right] = tiling.pieces.map((piece) => {
    const local = buildBaseplateSolid(pieceToBaseplateParams(piece, params), true);
    const turned =
      piece.placementRotationDeg === 180
        ? rotate(local, 180, { at: [0, 0, 0], axis: [0, 0, 1] })
        : local;
    if (turned !== local) local.delete();
    const cx = piece.gridOffsetX * GU + (piece.widthUnits * GU) / 2 - totalW / 2;
    const cy = piece.gridOffsetY * GU + (piece.depthUnits * GU) / 2 - totalD / 2;
    const placed = translate(turned, [cx, cy, 0]);
    turned.delete();
    return placed;
  });
  const [a] = tiling.pieces;
  return {
    left,
    right,
    seamX: a.gridOffsetX * GU + a.widthUnits * GU - totalW / 2,
    cellDepthMm: tiling.totalDepthUnits * GU,
  };
}

/** A bin foot seated in the cell beside the seam, on the given side of it. */
function footBeside(joint: Joint, side: -1 | 1, plateTop: number): Shape3D {
  const socket = buildSingleCellSocket(GU - CLEARANCE, joint.cellDepthMm - CLEARANCE);
  const top = getBounds(socket).zMax;
  const foot = translate(socket, [joint.seamX + (side * GU) / 2, 0, plateTop - top]);
  socket.delete();
  return foot;
}

interface JointReport {
  readonly seated: number;
  /** Overlap after the right piece moves away from the seam. */
  readonly caught: number;
  /** Overlap after the right piece moves along the seam. */
  readonly bearing: number;
  readonly intoFeet: number;
}

/** Overlap of the left piece with the right piece moved by (dx, dy). */
function overlapMoved(joint: Joint, dx: number, dy: number): number {
  const moved = translate(joint.right, [dx, dy, 0]);
  const v = overlap(joint.left, moved);
  moved.delete();
  return v;
}

function measureJoint(params: ResolvedBaseplateParams): JointReport {
  const joint = buildJoint(params);
  try {
    const plateTop = Math.max(getBounds(joint.left).zMax, getBounds(joint.right).zMax);
    const seated = overlap(joint.left, joint.right);
    const caught = overlapMoved(joint, PULL_MM, 0);
    const bearing = overlapMoved(joint, 0, SHIFT_MM);
    const leftFoot = footBeside(joint, -1, plateTop);
    const rightFoot = footBeside(joint, 1, plateTop);
    const intoFeet = overlap(joint.right, leftFoot) + overlap(joint.left, rightFoot);
    leftFoot.delete();
    rightFoot.delete();
    return { seated, caught, bearing, intoFeet };
  } finally {
    joint.left.delete();
    joint.right.delete();
  }
}

const CASES: ReadonlyArray<readonly [string, PlateOptions]> = [
  ['one cell deep', { depth: 1 }],
  ['half a cell deep', { depth: 0.5 }],
  ['magnet holes', { depth: 1, stored: { magnetHoles: true } }],
  ['low profile', { depth: 1, lowProfile: true }],
  ['loosest fit offset', { depth: 1, stored: { connectorFitOffset: 0.3 } }],
  ['tightest fit offset', { depth: 1, stored: { connectorFitOffset: -0.3 } }],
  ['0.8 mm nozzle', { depth: 1, nozzleSizeMm: 0.8 }],
  ['fewer unique parts', { depth: 1, stored: { preferIdenticalPieces: true } }],
  ['inverted', { depth: 1, stored: { invertDovetails: true } }],
  ['eco plate', { depth: 1, stored: { ecoPlate: true } }],
  [
    'screw holes',
    {
      depth: 1,
      stored: {
        magnetHoles: true,
        screwHoles: {
          enabled: true,
          diameter: mm(3.4),
          headStyle: 'countersink',
          headDiameter: mm(6),
          screwsPerPiece: 8,
        },
      },
    },
  ],
  [
    'mount magnets',
    { depth: 1, stored: { mountMagnets: { enabled: true, diameter: mm(6.5), depth: mm(2.5) } } },
  ],
];

describe('one connector at the middle of a one-cell seam', () => {
  for (const style of [undefined, 'puzzle'] as const) {
    const name = style ?? 'dovetail';
    it(`${name} on a cell boundary bears along the seam${style === 'puzzle' ? ' and catches' : ''}`, () => {
      const boundary = measureJoint(plateParams({ depth: 2, stored: { connectorStyle: style } }));
      expect(boundary.bearing).toBeGreaterThan(1);
      if (style === 'puzzle') expect(boundary.caught).toBeGreaterThan(1);
    }, 120_000);

    for (const [label, o] of CASES) {
      it(`${name}, ${label}: seats, holds, and clears the bin feet`, () => {
        const stored = { connectorStyle: style, ...o.stored };
        const report = measureJoint(plateParams({ ...o, stored }));
        // The same settings on a seam two cells long, where the site is a boundary.
        const ref = measureJoint(plateParams({ ...o, depth: 2, stored }));
        expect(report.seated, 'pieces overlap when seated').toBeLessThan(0.05);
        expect(report.intoFeet, 'connector reaches into a seated bin foot').toBeLessThan(0.02);
        // The wedge keeps less than a boundary tongue, but it has to hold.
        expect(report.bearing, 'bearing along the seam').toBeGreaterThan(HOLD_FLOOR * ref.bearing);
        expect(report.caught, 'catch on a pull').toBeGreaterThanOrEqual(HOLD_FLOOR * ref.caught);
      }, 120_000);
    }
  }
});
