// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS, DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/shared/constants/bin';
import type { BinParams, SplitConnectorConfig, WallCutoutShape } from '@/shared/types/bin';
import { initBrepjs, getGenerateSplitPreview } from './__kernel-tests__/wasmInit';
import { boundingBox } from './__kernel-tests__/meshAssertions';

beforeAll(async () => {
  await initBrepjs();
}, 30000);

const WALL_KEYS: SplitConnectorConfig = {
  ...DEFAULT_SPLIT_CONNECTOR_CONFIG,
  enabled: true,
  wallConnector: 'key',
};
const NO_CONNECTORS: SplitConnectorConfig = {
  ...DEFAULT_SPLIT_CONNECTOR_CONFIG,
  enabled: false,
  wallConnector: 'none',
};

/** The wall the seam crosses, and the axis the seam runs across. */
type Seam = 'front' | 'left';

function cutoutOver(seam: Seam, shape: WallCutoutShape, enabled = true): BinParams {
  const side = {
    enabled: true,
    width: 60,
    depth: 60,
    alignment: 'center',
    offset: 0,
    widthMm: null,
  };
  return {
    ...DEFAULT_BIN_PARAMS,
    width: seam === 'front' ? 6 : 2,
    depth: seam === 'front' ? 2 : 6,
    height: 6,
    walls: { ...DEFAULT_BIN_PARAMS.walls, enabled, shape, [seam]: side },
  };
}

interface Piece {
  readonly vertices: Float32Array;
}

interface Box {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
  readonly z: readonly [number, number];
}

function verticesIn(mesh: Piece, box: Box): number {
  const v = mesh.vertices;
  let count = 0;
  for (let i = 0; i < v.length; i += 3) {
    if (
      v[i] > box.x[0] &&
      v[i] < box.x[1] &&
      v[i + 1] > box.y[0] &&
      v[i + 1] < box.y[1] &&
      v[i + 2] > box.z[0] &&
      v[i + 2] < box.z[1]
    ) {
      count++;
    }
  }
  return count;
}

/**
 * Vertices in the band of the cut-open wall, within 5 mm of each piece's
 * seam and between two heights. Each preview piece comes in its own frame, so
 * the seam is the first piece's far edge and the second piece's near edge.
 */
function atSeam(pieces: readonly Piece[], seam: Seam, zMin: number, zMax: number): number {
  const [a, b] = pieces.map((p) => boundingBox(p.vertices));
  const seams = seam === 'front' ? [a.maxX, b.minX] : [a.maxY, b.minY];
  return pieces.reduce((sum, piece, i) => {
    const s = seams[i] ?? 0;
    const along: readonly [number, number] = [s - 5, s + 5];
    const box: Box =
      seam === 'front'
        ? { x: along, y: [a.minY - 1, a.minY + 5], z: [zMin, zMax] }
        : { x: [a.minX - 1, a.minX + 5], y: along, z: [zMin, zMax] };
    return sum + verticesIn(piece, box);
  }, 0);
}

function split(seam: Seam, params: BinParams, config: SplitConnectorConfig): readonly Piece[] {
  const generate = getGenerateSplitPreview();
  const result =
    seam === 'front' ? generate(params, [0], [], config) : generate(params, [], [0], config);
  return result.pieces;
}

/** Above the floor of a 60% drop on this 6u wall, and below the wall top. */
const OPENING: readonly [number, number] = [28, 60];
const BELOW_OPENING: readonly [number, number] = [0, 26];

describe('split bin: wall keys and wall cutouts', () => {
  it.each(['front', 'left'] as const)(
    'a key on the %s wall without a cutout stands up to the probe height',
    (seam) => {
      const keyed = split(seam, cutoutOver(seam, 'u-shape', false), WALL_KEYS);
      expect(atSeam(keyed, seam, ...OPENING)).toBeGreaterThan(0);
    }
  );

  it('a solid bin keeps its full key, because it takes no wall cutouts', () => {
    const cutout = cutoutOver('front', 'u-shape');
    const params = { ...cutout, base: { ...cutout.base, solid: true } };
    const plain = split('front', params, NO_CONNECTORS);
    const keyed = split('front', params, WALL_KEYS);
    expect(atSeam(keyed, 'front', ...OPENING)).toBeGreaterThan(atSeam(plain, 'front', ...OPENING));
  });

  it.each([
    ['front', 'u-shape'],
    ['front', 'funnel'],
    ['left', 'u-shape'],
    ['left', 'funnel'],
  ] as const)('leaves a %s %s cutout over the seam open', (seam, shape) => {
    const params = cutoutOver(seam, shape);
    const plain = split(seam, params, NO_CONNECTORS);
    const keyed = split(seam, params, WALL_KEYS);
    expect(atSeam(plain, seam, ...OPENING)).toBe(0);
    expect(atSeam(keyed, seam, ...OPENING)).toBe(0);
    expect(atSeam(keyed, seam, ...BELOW_OPENING)).toBeGreaterThan(
      atSeam(plain, seam, ...BELOW_OPENING)
    );
  });
});
