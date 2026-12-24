// @vitest-environment node
/** The tag that names a drawer fit check strip, on the real kernel. */
import { beforeAll, describe, expect, it } from 'vitest';
import { box, getBounds, intersect, measureVolume, unwrap } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import type { FitCheckTag, ResolvedBaseplateParams } from '@/shared/types/bin';
import { isOk } from '@/core/result';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import {
  FIT_CHECK_TAG_TEXT_HEIGHT_MM,
  FIT_CHECK_TAG_THICKNESS_MM,
  fitCheckTagSize,
} from '@/shared/generation/fitCheckTag';
import { loadTestFonts } from '@/test/loadTestFonts';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { buildBaseplateSolid, clearBaseplateCaches, exportBaseplate } from './baseplateGenerator';

const TIMEOUT_MS = 60_000;

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts(['jetbrains-mono']);
}, TIMEOUT_MS);

const strip = (overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams => ({
  width: 3,
  depth: 1,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2.4,
  paddingLeft: 6,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  lightweight: true,
  ...overrides,
});

const W1: FitCheckTag = { text: 'W1', side: 'back' };
const L1: FitCheckTag = { text: 'L1', side: 'right' };

const volumeOf = (shape: Shape3D): number => {
  const result = measureVolume(shape);
  if (!isOk(result)) throw new Error('measureVolume failed');
  return result.value;
};

/** Volume of `shape` inside the box from `min` to `max`. */
function volumeIn(
  shape: Shape3D,
  min: readonly [number, number, number],
  max: readonly [number, number, number]
): number {
  const probe = box(max[0] - min[0], max[1] - min[1], max[2] - min[2], {
    at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
  });
  const hit = unwrap(intersect(shape as ValidSolid, probe));
  const volume = volumeOf(hit);
  probe.delete();
  hit.delete();
  return volume;
}

function openEdges(stl: ArrayBuffer): number {
  const parsed = parseSTLBinary(stl);
  if (!isOk(parsed)) throw new Error('STL parse failed');
  const { vertices } = parsed.value;
  const counts = new Map<string, number>();
  const key = (i: number): string =>
    [0, 1, 2].map((k) => Math.round(vertices[i + k] * 1e4)).join(',');
  for (let t = 0; t < vertices.length; t += 9) {
    const corners = [key(t), key(t + 3), key(t + 6)];
    for (let i = 0; i < 3; i++) {
      const edge = [corners[i], corners[(i + 1) % 3]].sort().join('|');
      counts.set(edge, (counts.get(edge) ?? 0) + 1);
    }
  }
  return [...counts.values()].filter((count) => count !== 2).length;
}

describe('fit check tag', () => {
  const joined: Partial<ResolvedBaseplateParams> = {
    connectorNubs: true,
    edges: { left: 'exterior', right: 'join', front: 'exterior', back: 'exterior' },
  };
  const cases: [string, Partial<ResolvedBaseplateParams>][] = [
    ['plain', {}],
    ['magnets', { magnetHoles: true }],
    ['low profile', { lowProfileBase: true }],
    ['eco', { ecoPlate: true }],
    ['solid floor', { solidFloor: true }],
    ['one cell', { width: 1, paddingLeft: 0 }],
    ['half cell', { width: 0.5, paddingLeft: 0 }],
    ['0.6 mm nozzle', { nozzleSizeMm: 0.6 }],
    ['dovetail', { ...joined, connectorStyle: 'dovetail' }],
    [
      'slots on all edges',
      { ...joined, connectorStyle: 'dovetailKey', connectorSlotsAllEdges: true },
    ],
  ];

  it.each(cases)(
    'is one watertight solid with the strip: %s',
    async (_name, overrides) => {
      const { data } = await exportBaseplate(strip({ ...overrides, fitCheckTag: W1 }), 'stl');
      expect(openEdges(data)).toBe(0);
    },
    TIMEOUT_MS
  );

  it.each(cases)(
    'adds only the tag, and leaves the strip as it was: %s',
    (_name, overrides) => {
      const plain = buildBaseplateSolid(strip(overrides), false);
      const tagged = buildBaseplateSolid(strip({ ...overrides, fitCheckTag: W1 }), false);
      const before = getBounds(plain);
      const after = getBounds(tagged);
      const { reachMm, bodyMm, pointMm } = fitCheckTagSize('W1', overrides.nozzleSizeMm);

      expect(after.xMin).toBeCloseTo(before.xMin, 2);
      expect(after.xMax).toBeCloseTo(before.xMax, 2);
      expect(after.yMin).toBeCloseTo(before.yMin, 2);
      expect(after.zMin).toBeCloseTo(before.zMin, 2);
      expect(after.zMax).toBeCloseTo(before.zMax, 2);
      expect(after.yMax - before.yMax).toBeCloseTo(reachMm, 1);

      const outline = (bodyMm + pointMm / 2) * reachMm * FIT_CHECK_TAG_THICKNESS_MM;
      const tagVolume = volumeIn(
        tagged,
        [after.xMin - 1, before.yMax, -1],
        [after.xMax + 1, after.yMax + 1, FIT_CHECK_TAG_THICKNESS_MM]
      );
      expect(tagVolume).toBeCloseTo(outline, 0);
      plain.delete();
      tagged.delete();
    },
    TIMEOUT_MS
  );

  it.each([
    ['2 cells', { width: 2 }],
    ['4 cells', { width: 4 }],
    ['1.5 cells', { width: 1.5 }],
    ['a tag wider than a cell', { gridUnitMm: 20, nozzleSizeMm: 0.8 }],
    ['1.5 cells, half cell first', { width: 1.5, fractionalEdgeX: 'start' as const }],
  ])(
    'leaves the connector slots open: %s',
    (_name, overrides) => {
      const params = strip({
        ...joined,
        ...overrides,
        paddingLeft: 0,
        connectorStyle: 'dovetailKey',
        connectorSlotsAllEdges: true,
      });
      const plain = buildBaseplateSolid(params, false);
      const tagged = buildBaseplateSolid({ ...params, fitCheckTag: W1 }, false);
      const { xMin, xMax, yMin, yMax, zMin, zMax } = getBounds(plain);
      const inside = (solid: Shape3D): number =>
        volumeIn(solid, [xMin - 1, yMin - 1, zMin - 1], [xMax + 1, yMax, zMax + 1]);
      expect(inside(tagged)).toBeCloseTo(inside(plain), 1);
      plain.delete();
      tagged.delete();
    },
    TIMEOUT_MS
  );

  /**
   * Raised ink under the mark, read in the tag's own frame: `u` runs toward the
   * point and `v` is up. Cells are 0 to 1 across one glyph.
   */
  function inkReader(tag: FitCheckTag, overrides: Partial<ResolvedBaseplateParams>) {
    const params = strip({ ...overrides, fitCheckTag: tag });
    const solid = buildBaseplateSolid(params, false);
    const onBack = tag.side === 'back';
    const { fontMm, bodyMm, pointMm, reachMm } = fitCheckTagSize(tag.text, undefined);
    const wall = onBack ? (params.depth * 42) / 2 : (params.width * 42) / 2;
    // Every strip here is three cells long, so the middle cell is at 0.
    const mid = 0;
    const center = -pointMm / 2;
    const read = (u0: number, u1: number, v0: number, v1: number): number => {
      const z0 = FIT_CHECK_TAG_THICKNESS_MM + 0.1;
      const z1 = FIT_CHECK_TAG_THICKNESS_MM + FIT_CHECK_TAG_TEXT_HEIGHT_MM - 0.1;
      const across = [mid + center + u0, mid + center + u1] as const;
      const [y0, y1] = onBack
        ? [wall + reachMm / 2 + v0, wall + reachMm / 2 + v1]
        : [wall + reachMm / 2 - v1, wall + reachMm / 2 - v0];
      return onBack
        ? volumeIn(solid, [across[0], y0, z0], [across[1], y1, z1])
        : volumeIn(solid, [y0, across[0], z0], [y1, across[1], z1]);
    };
    return { read, fontMm, bodyMm, solid };
  }

  it.each([
    ['along the width', { text: 'L', side: 'back' } as const, {}],
    [
      'along the length',
      { text: 'L', side: 'right' } as const,
      { width: 1, depth: 3, paddingLeft: 0 },
    ],
  ])(
    'reads toward the point, not mirrored: %s',
    (_name, tag, overrides) => {
      const { read, fontMm, solid } = inkReader(tag, overrides);
      const w = 0.3 * fontMm;
      const h = 0.4 * fontMm;
      const topLeft = read(-w, 0, 0.3, h);
      const topRight = read(0.05 * fontMm, w, 0.3, h);
      const bottomRight = read(0, w, -h, -0.3);
      expect(topLeft).toBeGreaterThan(0.1);
      expect(bottomRight).toBeGreaterThan(0.1);
      expect(topRight).toBeCloseTo(0, 2);
      solid.delete();
    },
    TIMEOUT_MS
  );

  it(
    'points to the right on a width strip and to the back on a length strip',
    () => {
      const width = buildBaseplateSolid(strip({ paddingLeft: 0, fitCheckTag: W1 }), false);
      const length = buildBaseplateSolid(
        strip({ width: 1, depth: 3, paddingLeft: 0, fitCheckTag: L1 }),
        false
      );
      const { bodyMm, pointMm, reachMm } = fitCheckTagSize('W1', undefined);
      const end = (bodyMm + pointMm) / 2;
      const [out, far] = [21.1, 21 + reachMm / 4];
      const slab = FIT_CHECK_TAG_THICKNESS_MM;
      // Beside the point the outline is cut away. At the flat end it is full.
      expect(volumeIn(width, [end - pointMm / 2, out, 0], [end, far, slab])).toBeCloseTo(0, 2);
      expect(volumeIn(width, [-end, out, 0], [-end + pointMm / 2, far, slab])).toBeGreaterThan(1);
      expect(volumeIn(length, [out, end - pointMm / 2, 0], [far, end, slab])).toBeCloseTo(0, 2);
      expect(volumeIn(length, [out, -end, 0], [far, -end + pointMm / 2, slab])).toBeGreaterThan(1);
      width.delete();
      length.delete();
    },
    TIMEOUT_MS
  );

  it(
    'never reaches the slab cache, so an untagged plate stays untagged',
    () => {
      clearBaseplateCaches();
      buildBaseplateSolid(strip({ fitCheckTag: W1 }), false).delete();
      const plain = buildBaseplateSolid(strip(), false);
      expect(getBounds(plain).yMax).toBeCloseTo(21, 2);
      plain.delete();
    },
    TIMEOUT_MS
  );
});
