// @vitest-environment node
/**
 * Real-kernel tests for `findBottomEdges` — the scoop-fillet edge selector.
 *
 * Regression for GH: the selector must return only edges that lie flat in
 * the bottom plane, never a box's vertical corner edges. Filleting a vertical
 * edge rounds the cutout corner all the way to the top rim and leaves a
 * degenerate single-face sliver there, which exports as a non-manifold STL edge.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { box, faceGeomType, getBounds, getFaces, measureVolume } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { isOk } from '@/core/result';
import { findBottomEdges, buildCutoutCuts, labelCenterInFootprint } from './cutoutBuilder';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { cutToolDepth, planCutoutCuts, unitCopies } from '@/shared/utils/cutoutCutPlan';
import type { CutoutCutUnit } from '@/shared/utils/cutoutCutPlan';
import { entryEdgeStations } from '@/shared/utils/cutoutFit';
import { MIXED_CUTOUTS } from '@/test/mixedCutouts';

beforeAll(async () => {
  const { initBrepjs } = await import('./__kernel-tests__/wasmInit');
  await initBrepjs();
  await loadTestFonts();
}, 60_000);

function meshCutoutParams(over: Partial<Cutout> = {}): BinParams {
  const cutout: Cutout = {
    id: 'm1',
    shape: 'mesh',
    meshId: 'asset-1',
    x: 10,
    y: 10,
    width: 20,
    depth: 12,
    cutDepth: 6,
    rotation: 0,
    cornerRadius: 0,
    label: 'AB',
    engraveLabel: true,
    groupId: null,
    ...over,
  };
  return {
    ...DEFAULT_BIN_PARAMS,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    cutouts: [cutout],
  };
}

describe('mesh (STL) cutout labels (#4030)', () => {
  it('engraves a label on a mesh cutout even though its cavity is mesh-domain', () => {
    // The mesh imprint itself is subtracted post-tessellation, so the ONLY BREP
    // tool here is the engraved label, which regressed to nothing for mesh.
    const withLabel = buildCutoutCuts(meshCutoutParams(), 80, 80, 35);
    try {
      expect(withLabel.cutTools.length + withLabel.fuseTools.length).toBeGreaterThan(0);
    } finally {
      for (const t of [...withLabel.cutTools, ...withLabel.fuseTools]) t.delete();
    }
  }, 60_000);

  it('builds nothing for a mesh cutout with no label (cavity stays mesh-domain)', () => {
    const noLabel = buildCutoutCuts(
      meshCutoutParams({ engraveLabel: false, label: '' }),
      80,
      80,
      35
    );
    expect(noLabel.cutTools.length + noLabel.fuseTools.length).toBe(0);
  }, 60_000);
});

describe('findBottomEdges', () => {
  it('selects only the flat bottom edges, excluding vertical corner edges', () => {
    // 20×20×10 box centered so its bottom face sits at z=0.
    const solid = box(20, 20, 10, { at: [0, 0, 5] });
    try {
      const edges = findBottomEdges(solid, 0, { minX: -10, minY: -10, maxX: 10, maxY: 10 });

      // A sharp box has exactly four bottom edges; the four verticals (zMax=10)
      // and four top edges (zMin=10) must be excluded.
      expect(edges.length).toBe(4);
      for (const e of edges) {
        const b = getBounds(e);
        // Every selected edge lies fully in the z≈0 plane — no vertical edge
        // (which spans up to the top) leaks in, in either direction.
        expect(b.zMin).toBeGreaterThanOrEqual(-0.1);
        expect(b.zMax).toBeLessThanOrEqual(0.1);
      }
    } finally {
      solid.delete();
    }
  }, 60_000);
});

describe('labelCenterInFootprint on a trapezoid', () => {
  // 24 wide at the bottom, 12 at the top, 50 long, centred on the origin.
  const chisel = {
    id: 't',
    shape: 'trapezoid',
    x: 0,
    y: 0,
    width: 24,
    depth: 50,
    taper: 0.5,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: 'X',
    groupId: null,
  } as Cutout;

  it('reads the narrow end as fill beside it and the wide end as floor', () => {
    expect(labelCenterInFootprint(chisel, 9, 20)).toBe(false);
    expect(labelCenterInFootprint(chisel, 9, -20)).toBe(true);
    expect(labelCenterInFootprint(chisel, 0, 0)).toBe(true);
  });
});

describe('labelCenterInFootprint over an island', () => {
  const at = (x: number, y: number) => ({
    x,
    y,
    handleIn: null,
    handleOut: null,
    symmetric: false,
  });
  const square = (x0: number, y0: number, x1: number, y1: number) => [
    at(x0, y0),
    at(x1, y0),
    at(x1, y1),
    at(x0, y1),
  ];
  // A 40 × 20 pocket centred on (30, 20), a 10 × 10 island in its middle, 1mm clearance.
  const pocket = {
    id: 'p',
    shape: 'path',
    x: 10,
    y: 10,
    width: 40,
    depth: 20,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: 'X',
    groupId: null,
    clearance: 1,
    path: square(10, 10, 50, 30),
    holes: [square(25, 15, 35, 25)],
  } as Cutout;

  it('puts a caption on the island top, where the bin keeps its surface', () => {
    expect(labelCenterInFootprint(pocket, 0, 0)).toBe(false);
  });

  // 0.5mm inside the drawn island edge, inside the 1mm the clearance cuts away.
  it('puts a caption in the clearance strip round the island on the floor', () => {
    expect(labelCenterInFootprint(pocket, -4.5, 0)).toBe(true);
  });

  it('puts a caption between the island and the wall on the floor', () => {
    expect(labelCenterInFootprint(pocket, -15, 0)).toBe(true);
  });
});

describe('buildCutoutCuts follows the shared cut plan', () => {
  const params: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    cutoutConfig: { topOffset: 0 },
    cutouts: MIXED_CUTOUTS.filter((c) => c.shape !== 'text'),
  };
  const plan = planCutoutCuts(params.cutouts, params, { through: true });
  const isThrough = (u: CutoutCutUnit): boolean => u.kind === 'single' && u.through;
  // Each copy's footprint in the tool frame: the 80 mm floor is centred on the origin.
  const footprints = (units: CutoutCutUnit[]) =>
    units.flatMap((u) =>
      unitCopies(u).map((copy) => ({
        x:
          (Math.min(...copy.map((c) => c.x)) + Math.max(...copy.map((c) => c.x + c.width))) / 2 -
          40,
        y:
          (Math.min(...copy.map((c) => c.y)) + Math.max(...copy.map((c) => c.y + c.depth))) / 2 -
          40,
        floorZ: 16 - Math.max(...copy.map((c) => cutToolDepth(c, 16))),
      }))
    );
  const pockets = footprints([
    ...plan.filter((u) => u.kind === 'single' && !isThrough(u)),
    ...plan.filter((u) => u.kind === 'group'),
  ]);
  let cutTools: Shape3D[] = [];
  let throughTools: Shape3D[] = [];
  beforeAll(() => {
    ({ cutTools, throughTools = [] } = buildCutoutCuts(params, 80, 80, 16, undefined, 5));
  });

  it('builds one tool for each copy that the plan lists, in plan order, where the copy sits', () => {
    expect(pockets).toHaveLength(7);
    expect(cutTools).toHaveLength(pockets.length);
    cutTools.forEach((tool, i) => {
      const b = getBounds(tool);
      expect((b.xMin + b.xMax) / 2).toBeCloseTo(pockets[i].x, 2);
      expect((b.yMin + b.yMax) / 2).toBeCloseTo(pockets[i].y, 2);
      expect(b.zMin).toBeCloseTo(pockets[i].floorZ, 2);
    });
    const through = footprints(plan.filter(isThrough));
    expect(throughTools).toHaveLength(1);
    const b = getBounds(throughTools[0]);
    expect((b.xMin + b.xMax) / 2).toBeCloseTo(through[0].x, 2);
    expect(b.zMin).toBeLessThan(0);
  });

  it("carves the subtract group's front member out of the rest", () => {
    const vol = measureVolume(cutTools[cutTools.length - 1]);
    if (!isOk(vol)) throw new Error('measureVolume failed');
    expect(vol.value).toBeCloseTo((20 * 20 - 6 * 6) * 5, 0);
  });
});

describe('round pocket with an entry edge', () => {
  const roundFaces = (over: Partial<Cutout>): string[] => {
    const params = meshCutoutParams({
      shape: 'circle',
      meshId: undefined,
      width: 18,
      depth: 18,
      label: '',
      engraveLabel: false,
      chamferWidth: 0.8,
      ...over,
    });
    const { cutTools, fuseTools } = buildCutoutCuts(params, 80, 80, 35);
    try {
      expect(cutTools).toHaveLength(1);
      return getFaces(cutTools[0]).map((face) => faceGeomType(face));
    } finally {
      for (const tool of [...cutTools, ...fuseTools]) tool.delete();
    }
  };

  // A polygon in place of the circle has a face for each side, and thirty such
  // pockets run a build past its time limit on a slow device.
  it('has one curved face for each band of a chamfer', () => {
    const faces = roundFaces({});
    expect(faces.filter((type) => type === 'CONE')).toHaveLength(1);
    expect(faces.filter((type) => type === 'CYLINDRE').length).toBeGreaterThan(0);
    expect(faces.length).toBeLessThanOrEqual(5);
  });

  it('has one cone for each step of a round', () => {
    const faces = roundFaces({ entryProfile: 'round' });
    const steps = entryEdgeStations('round').length - 1;
    expect(faces.filter((type) => type === 'CONE')).toHaveLength(steps);
    expect(faces.length).toBeLessThanOrEqual(steps + 4);
  });

  // The last step of a round and the straight wall above a sunk mouth have radii
  // that differ by a rounding error at some sizes.
  it.each([2, 6, 10, 18])('builds a %d mm round sunk into a tray', (size) => {
    const base = meshCutoutParams({ meshId: undefined, label: '', engraveLabel: false });
    const [template] = base.cutouts;
    const params: BinParams = {
      ...base,
      cutouts: [
        {
          ...template,
          id: 'tray',
          shape: 'rectangle',
          x: 10,
          y: 10,
          width: 50,
          depth: 50,
          cutDepth: 5,
        },
        {
          ...template,
          id: 'hole',
          shape: 'circle',
          x: 30,
          y: 30,
          width: size,
          depth: size,
          cutDepth: 12,
          chamferWidth: 0.8,
          entryProfile: 'round',
        },
      ],
    };
    const { cutTools, fuseTools } = buildCutoutCuts(params, 80, 80, 35);
    try {
      expect(cutTools).toHaveLength(2);
      const hole = getBounds(cutTools[1]);
      expect(hole.xMax - hole.xMin).toBeCloseTo(size + 1.6, 1);
      expect(hole.zMax).toBeGreaterThanOrEqual(35);
    } finally {
      for (const tool of [...cutTools, ...fuseTools]) tool.delete();
    }
  });
});
