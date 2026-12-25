// @vitest-environment node
/**
 * Manifold-KERNEL (draft preview) round pockets with an entry edge.
 *
 * The cuts skip a tool whose bounds miss the bin, so a tool that reports stale
 * bounds leaves its pocket uncut, with a closed mesh and no error.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { initManifoldKernel } from './__kernel-tests__/kernelInit';
import { meshVolume } from './__kernel-tests__/meshAssertions';
import { generateBin } from './binGenerator';

const DIAMETER = 18;
const DEPTH = 8;
const EDGE = 0.8;
const COLUMNS = [3, 23, 43, 63, 83, 103];
const ROWS = [3, 23, 43, 63, 83];
const COUNT = COLUMNS.length * ROWS.length;

beforeAll(async () => {
  await initManifoldKernel();
}, 30_000);

function volumeWith(pocket: Partial<Cutout> | null): number {
  const cutouts = COLUMNS.flatMap((x) =>
    ROWS.map((y): Cutout => ({
      id: `${x}-${y}`,
      shape: 'circle',
      x,
      y,
      width: DIAMETER,
      depth: DIAMETER,
      cutDepth: DEPTH,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      scoopRadiusW: 0,
      scoopRadiusD: 0,
      ...pocket,
    }))
  );
  const params: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    width: 3,
    depth: 3,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    cutouts: pocket ? cutouts : [],
  };
  return meshVolume(generateBin(params));
}

describe('draft round pocket with an entry edge', () => {
  it.each(['chamfer', 'round'] as const)(
    'cuts every pocket with a %s',
    (entryProfile) => {
      const solid = volumeWith(null);
      const plain = solid - volumeWith({});
      const edged = solid - volumeWith({ chamferWidth: EDGE, entryProfile });
      const share = entryProfile === 'chamfer' ? 1 / 2 : 1 - Math.PI / 4;
      const band = COUNT * Math.PI * DIAMETER * EDGE * EDGE * share;

      expect(plain).toBeGreaterThan(0.9 * COUNT * Math.PI * (DIAMETER / 2) ** 2 * DEPTH);
      expect(edged - plain).toBeGreaterThan(0.7 * band);
      expect(edged - plain).toBeLessThan(1.4 * band);
    },
    60_000
  );
});
