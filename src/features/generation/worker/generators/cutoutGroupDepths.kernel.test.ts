// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { getBounds, isValid } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { MeshData } from '@/features/generation/bridge/types';
import type { Cutout } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { initTestKernel } from '@/test/initTestKernel';
import {
  assertWatertight,
  boundingBox,
  triangleArea,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import {
  buildParams,
  makeCutout,
} from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import { generateBin } from '@/features/generation/worker/generators/binGenerator';
import {
  buildGroupedCutouts,
  buildUngroupedCutout,
} from '@/features/generation/worker/generators/cutoutBuilder';
import { hasFlatFloor } from '@/features/generation/worker/generators/cutoutGroupFloor';

beforeAll(async () => {
  await initTestKernel();
}, 60_000);

const SURFACE_Z = 20;

type Member = Parameters<typeof makeCutout>[0];

const slot: Member = {
  shape: 'slot',
  x: 30,
  y: 20,
  width: 16,
  depth: 70,
  cutDepth: 12,
  scoopRadius: 4,
};
const circle: Member = {
  shape: 'circle',
  x: 26,
  y: 43,
  width: 24,
  depth: 24,
  cutDepth: 8,
  scoopRadius: 4,
};
const long: Member = {
  x: 30,
  y: 20,
  width: 14,
  depth: 70,
  cutDepth: 12,
  cornerRadius: 2,
  scoopRadius: 2,
};
const wide: Member = {
  x: 25,
  y: 11,
  width: 24,
  depth: 18,
  cutDepth: 18,
  cornerRadius: 2,
  scoopRadius: 2,
};

const GROUPS: readonly { readonly name: string; readonly members: readonly Member[] }[] = [
  { name: 'a slot and a circle', members: [slot, circle] },
  { name: 'two rounded rectangles', members: [long, wide] },
  { name: 'three depths', members: [long, wide, { ...circle, scoopRadius: 2 }] },
  { name: 'a scoop for each cutout', members: [slot, { ...circle, scoopRadius: 2 }] },
  {
    name: 'an entry edge',
    members: [slot, circle].map((member) => ({ ...member, chamferWidth: 1 })),
  },
];

function grouped(members: readonly Member[]): Cutout[] {
  return members.map((member, i) => makeCutout({ ...member, id: `member-${i}`, groupId: 'g1' }));
}

function withoutScoop(cutouts: readonly Cutout[]): Cutout[] {
  return cutouts.map((cutout) => ({ ...cutout, scoopRadiusW: 0, scoopRadiusD: 0 }));
}

function exportBin(cutouts: Cutout[]): MeshData {
  const params = buildParams({
    width: 2,
    depth: 3,
    height: 4,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true, stackingLip: false },
    cutouts,
  });
  return generateBin(params, undefined, true);
}

function flatArea({ vertices, indices }: MeshData, z: number): number {
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3);
    if ([a, b, c].every((v) => Math.abs(vertices[v * 3 + 2] - z) < 0.01)) {
      area += triangleArea(vertices, a, b, c);
    }
  }
  return area;
}

function groupTool(cutouts: Cutout[]): Shape3D {
  const [tool] = buildGroupedCutouts(cutouts, SURFACE_Z, 0, 0);
  return tool;
}

describe.each(GROUPS)('the scoop of a group with different depths: $name', ({ members }) => {
  const cutouts = grouped(members);

  it('rounds the floor of each cutout', () => {
    const square = exportBin(withoutScoop(cutouts));
    const rounded = exportBin(cutouts);
    const top = boundingBox(square.vertices).maxZ;
    for (const { cutDepth } of cutouts) {
      const before = flatArea(square, top - cutDepth);
      expect(before, `floor at ${cutDepth} mm`).toBeGreaterThan(10);
      expect(flatArea(rounded, top - cutDepth), `floor at ${cutDepth} mm`).toBeLessThan(
        before - 10
      );
    }
    assertWatertight(rounded);
  });

  it('keeps each floor flat', () => {
    const square = groupTool(withoutScoop(cutouts));
    const rounded = groupTool(cutouts);
    const bounds = withoutScoop(cutouts).map((cutout) => {
      const tool = buildUngroupedCutout(cutout, SURFACE_Z, 0, 0);
      if (!tool) throw new Error('the cutout was not built');
      return getBounds(tool);
    });
    const radius = Math.max(...cutouts.map((cutout) => cutout.scoopRadiusW ?? 0));
    expect(isValid(rounded)).toBe(true);
    expect(hasFlatFloor(rounded, square, bounds, radius)).toBe(true);
  });
});

describe('the radius of the scoop on each floor', () => {
  const square20: Member = { y: 40, width: 20, depth: 20 };

  it.each([
    { name: 'a slot and a circle', members: [slot, circle] },
    { name: 'two rounded rectangles', members: [long, wide] },
    { name: 'a scoop for each cutout', members: [slot, { ...circle, scoopRadius: 2 }] },
    {
      name: 'a shallow cutout with an entry edge',
      members: [
        { ...square20, x: 20, cutDepth: 3, chamferWidth: 1, scoopRadius: 3 },
        { ...square20, x: 32, cutDepth: 12, scoopRadius: 6 },
      ],
    },
  ])('is the one of the cutout on the deepest floor: $name', ({ members }) => {
    const cutouts = grouped(members);
    const deepest = cutouts.reduce((a, b) => (b.cutDepth > a.cutDepth ? b : a));
    const mesh = exportBin(cutouts);
    const floor = boundingBox(mesh.vertices).maxZ - deepest.cutDepth;
    const alone = exportBin([{ ...deepest, groupId: null }]);
    expect(flatArea(mesh, floor)).toBeCloseTo(flatArea(alone, floor), 0);
  });
});

describe('a shallow cutout inside a deeper one', () => {
  it('leaves the scoop on the deeper floor', () => {
    const cutouts = grouped([wide, { ...wide, x: 30, y: 15, width: 10, depth: 8, cutDepth: 6 }]);
    const square = exportBin(withoutScoop(cutouts));
    const floor = boundingBox(square.vertices).maxZ - 18;
    expect(flatArea(exportBin(cutouts), floor)).toBeLessThan(flatArea(square, floor) - 10);
  });
});
