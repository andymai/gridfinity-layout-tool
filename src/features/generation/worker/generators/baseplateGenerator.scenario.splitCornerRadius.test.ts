// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { mm } from '@/core/types';
import { buildFullParams } from '@/features/baseplate/utils/buildFullParams';
import {
  computeBaseplateTiling,
  pieceToBaseplateParams,
} from '@/features/baseplate/utils/splitPlanner';
import { initBrepjs, getGenerateBaseplate } from './__kernel-tests__/wasmInit';
import { boundingBox } from './__kernel-tests__/meshAssertions';

const NO_OP = (): void => {};
const RADIUS = 33;

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

describe('split plate corner radius', () => {
  it('rounds the outer corner of each piece with the radius of the whole plate', () => {
    const plate = buildFullParams(
      {
        ...DEFAULT_BASEPLATE_PARAMS,
        paddingLeft: mm(13),
        paddingRight: mm(13),
        paddingFront: mm(25.5),
        paddingBack: mm(25.5),
        cornerRadius: mm(RADIUS),
        cornerRadii: undefined,
      },
      6,
      8,
      42,
      'end',
      'end',
      0.4
    );
    expect(plate.outline).toBeUndefined();
    const { pieces } = computeBaseplateTiling(plate, 256);
    expect(pieces).toHaveLength(4);

    for (const piece of pieces) {
      const mesh = getGenerateBaseplate()(pieceToBaseplateParams(piece, plate), NO_OP, false);
      expect(mesh.vertices.length).toBeGreaterThan(0);
      const bb = boundingBox(mesh.vertices);
      // The seams carry connectors, so only the outer sides are the slab's edges.
      const sx = piece.edges.left === 'exterior' ? 1 : -1;
      const sy = piece.edges.front === 'exterior' ? 1 : -1;
      const cx = (sx > 0 ? bb.minX : bb.maxX) + sx * RADIUS;
      const cy = (sy > 0 ? bb.minY : bb.maxY) + sy * RADIUS;
      let outside = 0;
      let onArc = 0;
      for (let i = 0; i < mesh.vertices.length; i += 3) {
        const x = mesh.vertices[i];
        const y = mesh.vertices[i + 1];
        if ((x - cx) * sx > 0 || (y - cy) * sy > 0) continue;
        const d = Math.hypot(x - cx, y - cy);
        if (d > RADIUS + 0.05) outside++;
        if (Math.abs(d - RADIUS) <= 0.05 && Math.abs(x - cx) > 0.05 && Math.abs(y - cy) > 0.05)
          onArc++;
      }
      const at = `piece ${piece.row},${piece.col}`;
      expect(outside, `vertices past the ${RADIUS} mm arc on ${at}`).toBe(0);
      expect(onArc, `arc vertices on ${at}`).toBeGreaterThan(0);
    }
  }, 120_000);
});
