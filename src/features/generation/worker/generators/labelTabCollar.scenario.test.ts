/**
 * Label shelf under an extra wall height, measured on the export mesh.
 *
 * The collar raises the walls and the stacking lip, so the interior ceiling
 * under the lip's taper rises with them. A label that follows the collar sits
 * on that raised ceiling; one saved before the shelf followed it stays where
 * it was printed.
 *
 *   pnpm run test:run src/features/generation/worker/generators/labelTabCollar.scenario
 */
// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { boundingBox, columnCrossings, meshVolume } from './__kernel-tests__/meshAssertions';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { BinParams, LabelTabConfig } from '@/features/bin-designer/types';

const COLLAR_MM = 4;
const TAB_DEPTH = 12;

function reporterBin(label: Partial<LabelTabConfig>): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 6,
    extraWallHeightMm: COLLAR_MM,
    label: {
      ...DEFAULT_BIN_PARAMS.label,
      enabled: true,
      depth: TAB_DEPTH,
      width: 100,
      ...label,
    },
  };
}

// World Z of the wall top the lip fuses to: 6u, plus the collar.
const WALL_TOP_Z = 6 * GRIDFINITY_SPEC.HEIGHT_UNIT + COLLAR_MM;
const RAISED_CEILING_Z = WALL_TOP_Z - GRIDFINITY_SPEC.LIP_SMALL_TAPER;

/**
 * Highest surface over a column inside the back tab's footprint. The shelf is
 * extruded `COPLANAR_OVERLAP` proud of its plane, so it reads 0.01mm high.
 */
function tabTopZ(params: BinParams): number {
  const mesh = getGenerateBin()(params, undefined, true);
  const innerD = params.depth * 42 - GRIDFINITY_SPEC.TOLERANCE - 2 * params.wallThickness;
  // Off the axes, whose shared triangle edges double-count a crossing, and
  // midway through the shelf, well inboard of the lip's jut.
  const crossings = columnCrossings(mesh, 0.37, innerD / 2 - TAB_DEPTH / 2 - 0.41);
  const top = crossings[crossings.length - 1];
  if (top === undefined) throw new Error('the probe missed the bin');
  return top;
}

beforeAll(async () => {
  await initBrepjs();
}, 180000);

describe('label shelf under an extra wall height', () => {
  it('rises to the ceiling under the raised lip', () => {
    const top = tabTopZ(reporterBin({ followsExtraWallHeight: true }));
    expect(top).toBeCloseTo(RAISED_CEILING_Z, 1);
    expect(top).toBeLessThan(WALL_TOP_Z);
  }, 300000);

  it('builds an explicit height inside the collar', () => {
    const height = RAISED_CEILING_Z - GRIDFINITY_SPEC.SOCKET_HEIGHT - 1;
    const top = tabTopZ(reporterBin({ followsExtraWallHeight: true, height }));
    expect(top).toBeCloseTo(GRIDFINITY_SPEC.SOCKET_HEIGHT + height, 1);
  }, 300000);

  it('leaves a design saved before the shelf followed the collar where it was', () => {
    const top = tabTopZ(reporterBin({}));
    expect(top).toBeCloseTo(RAISED_CEILING_Z - COLLAR_MM, 1);
  }, 300000);

  it('keeps the interior fillet when the raised shelf sits above its top', () => {
    // A 2.7mm collar and a 1mm rim put the shelf top 1mm over the nominal wall
    // top, which is where the fillet's keep-out cutter ends.
    const bin = (interiorFilletMm: number): BinParams => ({
      ...reporterBin({ followsExtraWallHeight: true, lip: true, lipHeight: 1 }),
      extraWallHeightMm: 2.7,
      interiorFilletMm,
    });
    const plain = meshVolume(getGenerateBin()(bin(0), undefined, true));
    const filleted = meshVolume(getGenerateBin()(bin(4), undefined, true));
    expect(filleted - plain).toBeGreaterThan(100);
  }, 300000);

  it('does not grow the bin', () => {
    const mesh = getGenerateBin()(reporterBin({ followsExtraWallHeight: true }), undefined, true);
    expect(boundingBox(mesh.vertices).maxZ).toBeCloseTo(WALL_TOP_Z + GRIDFINITY_SPEC.LIP_HEIGHT, 1);
  }, 300000);
});
