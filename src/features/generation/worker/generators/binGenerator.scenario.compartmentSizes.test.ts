/** Compartments sized in mm come out of the real kernel at those sizes, whichever way it makes the dividers. */
// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { assertWatertight } from './__kernel-tests__/meshAssertions';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { isOk } from '@/core/result';
import { planCompartmentSizes } from '@/features/bin-designer/utils/compartmentSizePlan';
import type { BinParams } from '@/shared/types/bin';
import { binId, gridUnits } from '@/core/types';
import { planMergedBin } from '@/features/design-linking';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { createTestBin, createTestLayout, expectOk } from '@/test/testUtils';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

/** Where a line along `axis` crosses the mesh, in order. The other two coordinates are fixed. */
function crossings(mesh: MeshData, axis: 0 | 1, across: number, z: number): number[] {
  const { vertices, indices } = mesh;
  const other = axis === 0 ? 1 : 0;
  const hits: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[i + k] * 3);
    const at = (p: number): [number, number] => [vertices[p + other] - across, vertices[p + 2] - z];
    const [[ax, ay], [bx, by], [cx, cy]] = [at(a), at(b), at(c)];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-9) continue;
    const u = (bx * cy - cx * by) / area;
    const v = (cx * ay - ax * cy) / area;
    const w = 1 - u - v;
    if (u < 0 || v < 0 || w < 0) continue;
    hits.push(u * vertices[a + axis] + v * vertices[b + axis] + w * vertices[c + axis]);
  }
  return hits.sort((p, q) => p - q).filter((x, i, all) => i === 0 || x - all[i - 1] > 1e-3);
}

/** The air between the walls along a line: it enters the first wall, so each second gap is air. */
function openings(mesh: MeshData, axis: 0 | 1, across: number, z: number): number[] {
  const at = crossings(mesh, axis, across, z);
  expect(at.length % 2).toBe(0);
  return at.slice(1, -1).flatMap((x, i, inner) => (i % 2 === 0 ? [inner[i + 1] - x] : []));
}

describe.each([
  ['cut from the body', 'auto', false],
  ['cut from the body, for export', 'auto', true],
  ['built as walls', 12, false],
  ['built as walls, for export', 12, true],
] as const)('compartments of exact sizes, %s', (name, dividerHeight, forExport) => {
  it('stand at the sizes asked for on both axes', () => {
    const bin: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      height: 5,
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, dividerHeight },
    };
    const plan = planCompartmentSizes(bin, { columns: [20, 31.5, null], rows: [27, null] });
    if (!isOk(plan)) throw new Error(plan.error.reason);
    expect(plan.value.dividerOverrides?.length).toBeGreaterThan(0);
    const mesh = getGenerateBin()({ ...bin, compartments: plan.value }, undefined, forExport);
    assertWatertight(mesh, `compartment sizes, ${name}`);
    // A line through the middle of each row and each column, above the floor and under the dividers.
    for (const y of [-25.3, 15.7]) {
      const widths = openings(mesh, 0, y, 14.3);
      expect(widths).toHaveLength(3);
      expect(widths[0]).toBeCloseTo(20, 1);
      expect(widths[1]).toBeCloseTo(31.5, 1);
    }
    for (const x of [-50.3, -24.7, 30.9]) {
      const depths = openings(mesh, 1, x, 14.3);
      expect(depths).toHaveLength(2);
      expect(depths[0]).toBeCloseTo(27, 1);
    }
  }, 60_000);
});

describe('a merge of four bins on uneven grid lines', () => {
  it('stands each divider where the wall between the bins was', () => {
    const places = [
      [0, 0, 5, 3.5],
      [5, 0, 7, 3.5],
      [0, 3.5, 3.5, 6],
      [3.5, 3.5, 8.5, 6],
    ];
    const bins = places.map(([x, y, width, depth], i) =>
      createTestBin({
        id: binId(`b${i}`),
        x: gridUnits(x),
        y: gridUnits(y),
        width: gridUnits(width),
        depth: gridUnits(depth),
      })
    );
    const { params } = expectOk(planMergedBin(bins, createTestLayout()));
    const mesh = getGenerateBin()(params, undefined, true);
    assertWatertight(mesh, 'merged bins');
    const { innerW, innerD } = dividedInterior(params);
    const wallAt = (axis: 0 | 1, across: number): number => {
      const faces = crossings(mesh, axis, across, 14.3);
      expect(faces).toHaveLength(6);
      expect(faces[3] - faces[2]).toBeCloseTo(params.compartments.thickness, 2);
      return (faces[2] + faces[3]) / 2;
    };
    expect(wallAt(0, -100.3)).toBeCloseTo(innerW * (5 / 12 - 0.5), 2);
    expect(wallAt(0, 80.7)).toBeCloseTo(innerW * (3.5 / 12 - 0.5), 2);
    for (const x of [-200.3, -70.7, 150.9]) {
      expect(wallAt(1, x)).toBeCloseTo(innerD * (3.5 / 9.5 - 0.5), 2);
    }
  }, 60_000);
});

describe.each([[[15, 7, 20, null]], [[20, 20, null]]])('columns of %j', (columns) => {
  it('stand at their widths, with dividers far from an even grid', () => {
    const bin: BinParams = { ...DEFAULT_BIN_PARAMS, width: 5, depth: 1, height: 5 };
    const plan = planCompartmentSizes(bin, { columns, rows: [null] });
    if (!isOk(plan)) throw new Error(plan.error.reason);
    const mesh = getGenerateBin()({ ...bin, compartments: plan.value }, undefined, true);
    assertWatertight(mesh, 'narrow columns');
    const widths = openings(mesh, 0, 0.7, 14.3);
    expect(widths).toHaveLength(columns.length);
    columns.forEach((mm, i) => {
      if (mm !== null) expect(widths[i]).toBeCloseTo(mm, 1);
    });
  }, 60_000);
});
