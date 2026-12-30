// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { box, getBounds, intersect, isErr, measureVolume, rotate, translate, unwrap } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import {
  calculateSlotPositions,
  getDividerLockPlan,
  getEffectiveSlotDimensions,
} from '@/shared/utils/slotMath';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import { buildParams } from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import { buildUniqueDividerPieces } from '@/features/generation/worker/generators/dividerBuilder';
import { LIP_TAPER_WIDTH } from '@/features/generation/worker/generators/generatorConstants';
import {
  createInitialContext,
  runPipeline,
} from '@/features/generation/worker/generators/pipeline';
import { booleanStage } from '@/features/generation/worker/generators/pipeline/stages/booleanStage';
import { featuresStage } from '@/features/generation/worker/generators/pipeline/stages/featuresStage';
import { shellStage } from '@/features/generation/worker/generators/pipeline/stages/shellStage';

beforeAll(async () => {
  await initBrepjs();
}, 120_000);

function overlapAt(bin: Shape3D, part: Shape3D, shiftX: number): number {
  const moved = translate(part, [shiftX, 0, 0]);
  try {
    const hit = intersect(bin, moved, { optimisation: 'none' });
    if (isErr(hit)) {
      if (hit.error.code === 'INTERSECT_NOT_3D') return 0;
      throw new Error(`${hit.error.code}: ${hit.error.message}`);
    }
    try {
      return unwrap(measureVolume(hit.value));
    } finally {
      hit.value.delete();
    }
  } finally {
    moved.delete();
  }
}

describe('a wall-to-wall divider in its slots', () => {
  it.each([
    { wall: 0.8, length: 124.6, play: 0.3 },
    { wall: 1.2, length: 124.0, play: 0.3 },
    { wall: 1.6, length: 123.5, play: 0.4 },
    { wall: 2.0, length: 123.0, play: 0.5 },
    { wall: 2.4, length: 122.5, play: 0.6 },
  ])(
    'drops through the lip and slides end to end in a $wall mm wall',
    ({ wall, length, play }) => {
      const params = buildParams({
        width: 3,
        depth: 3,
        height: 6,
        wallThickness: wall,
        style: 'slotted',
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 40 },
          y: { enabled: false, pitch: 40 },
        },
      });
      const { solid: bin, dimensions: dim } = runPipeline(
        [shellStage, featuresStage, booleanStage],
        createInitialContext(params, undefined, true)
      );
      if (!bin) throw new Error('no bin');
      const { thickness, clearance } = params.dividerPieces;
      const { slotDepth } = getEffectiveSlotDimensions(wall, thickness, clearance);
      const lipInset = Math.max(0, LIP_TAPER_WIDTH - wall);
      const [crossY] = calculateSlotPositions(dim.innerD, params.slotConfig.x.pitch, lipInset);
      const seatZ = dim.floorThickness - dim.dividerGrooveDepth;
      const lock = getDividerLockPlan(thickness, clearance);

      const [piece] = buildUniqueDividerPieces(
        params,
        dim.innerW,
        dim.innerD,
        dim.wallHeight,
        dim.hasLip
      );
      const flat = getBounds(piece.shape);
      const pieceLength = flat.xMax - flat.xMin;
      const upright = rotate(piece.shape, 90, { axis: [1, 0, 0] });
      const seated = translate(upright, [
        0,
        crossY + thickness / 2,
        seatZ + (flat.yMax - flat.yMin) / 2 + 0.001,
      ]);
      const pathLow = seatZ + lock.headHeight + lock.throatHeight + 0.01;
      const pathHigh = getBounds(bin).zMax + 1;
      const wayIn = box(pieceLength, thickness, pathHigh - pathLow, {
        at: [0, crossY, (pathLow + pathHigh) / 2],
      });
      try {
        expect(pieceLength).toBeCloseTo(length, 3);
        expect(dim.innerW + 2 * slotDepth - pieceLength).toBeCloseTo(play, 3);
        expect(pathHigh).toBeGreaterThan(dim.wallHeight + 4);
        for (const [name, part] of [
          ['seated piece', seated],
          ['way in', wayIn],
        ] as const) {
          expect(overlapAt(bin, part, 0), `${name}, middle`).toBeLessThan(1e-4);
          for (const side of [-1, 1]) {
            const pushed = side * (play / 2 - 0.001);
            expect(overlapAt(bin, part, pushed), `${name}, pushed ${side}`).toBeLessThan(1e-4);
            const past = side * (play / 2 + 0.1);
            expect(overlapAt(bin, part, past), `${name}, past the slot ${side}`).toBeGreaterThan(
              0.5
            );
          }
        }
      } finally {
        for (const shape of [bin, piece.shape, upright, seated, wayIn]) shape.delete();
      }
    },
    180_000
  );
});
