// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { mm } from '@/core/types';
import type { StackPrintParams, StoredBaseplateParams } from '@/core/types';
import { buildFullParams } from '@/features/baseplate/utils/buildFullParams';
import { PLATE_CORNER_RADIUS } from '@/shared/generation/generatorConstants';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { initBrepjs, getGenerateBaseplate } from './__kernel-tests__/wasmInit';
import { boundingBox } from './__kernel-tests__/meshAssertions';

const NO_OP = (): void => {};
const STACK_ON: StackPrintParams = { enabled: true, gapMm: mm(0.2), copies: 3 };
const STACK_OFF: StackPrintParams = { ...STACK_ON, enabled: false };

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

function resolve(stored: StoredBaseplateParams): ResolvedBaseplateParams {
  return buildFullParams(stored, 3, 2, 42, 'end', 'end', 0.4);
}

/**
 * Checks each of the four outer corners of the plate's footprint against an
 * arc of `radius`: no vertex may sit outside the arc inside the corner's
 * r × r box, and the arc itself must be tessellated (some vertex on it).
 */
function expectRoundedCorners(params: ResolvedBaseplateParams, forExport: boolean, radius: number) {
  const mesh = getGenerateBaseplate()(params, NO_OP, forExport);
  expect(mesh.vertices.length).toBeGreaterThan(0);
  const bb = boundingBox(mesh.vertices);
  const corners = [
    { x: bb.minX, y: bb.minY, sx: 1, sy: 1 },
    { x: bb.maxX, y: bb.minY, sx: -1, sy: 1 },
    { x: bb.minX, y: bb.maxY, sx: 1, sy: -1 },
    { x: bb.maxX, y: bb.maxY, sx: -1, sy: -1 },
  ];
  const eps = 0.05;
  for (const c of corners) {
    const cx = c.x + c.sx * radius;
    const cy = c.y + c.sy * radius;
    let outside = 0;
    let onArc = 0;
    for (let i = 0; i < mesh.vertices.length; i += 3) {
      const x = mesh.vertices[i];
      const y = mesh.vertices[i + 1];
      if ((x - cx) * c.sx > 0 || (y - cy) * c.sy > 0) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d > radius + eps) outside++;
      if (Math.abs(d - radius) <= eps && Math.abs(x - cx) > eps && Math.abs(y - cy) > eps) onArc++;
    }
    expect(outside, `vertices past the arc at corner (${c.x}, ${c.y})`).toBe(0);
    expect(onArc, `arc vertices at corner (${c.x}, ${c.y})`).toBeGreaterThan(0);
  }
}

describe('vertical stack and corner radius', () => {
  it('keeps the corner radius when vertical stack is enabled', () => {
    // The panel shows a radius whether or not one was ever stored, so both an
    // untouched plate and one with a typed-in 2.5 mm must keep their rounding.
    const cases: { label: string; stored: StoredBaseplateParams; radius: number }[] = [
      {
        label: 'default radius',
        stored: { ...DEFAULT_BASEPLATE_PARAMS, cornerRadius: undefined, cornerRadii: undefined },
        radius: PLATE_CORNER_RADIUS,
      },
      {
        label: 'set radius',
        stored: { ...DEFAULT_BASEPLATE_PARAMS, cornerRadius: mm(2.5), cornerRadii: undefined },
        radius: 2.5,
      },
    ];
    for (const { label, stored, radius } of cases) {
      const flat = resolve(stored);
      const stacked = resolve({ ...stored, stackPrint: STACK_ON });
      const unstacked = resolve({ ...stored, stackPrint: STACK_OFF });

      expect(stacked.cornerRadius, label).toBe(flat.cornerRadius);
      expect(stacked.cornerRadii, label).toEqual(flat.cornerRadii);
      expect(unstacked.cornerRadius, label).toBe(flat.cornerRadius);
      expect(unstacked.cornerRadii, label).toEqual(flat.cornerRadii);
      expect(stacked.cornerRadius ?? PLATE_CORNER_RADIUS, label).toBe(radius);

      expectRoundedCorners(stacked, false, radius);
      expectRoundedCorners(stacked, true, radius);
      expectRoundedCorners(unstacked, true, radius);
    }
  }, 120_000);
});
