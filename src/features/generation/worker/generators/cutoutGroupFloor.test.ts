// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { box, fuseAll, getBounds, getDisposalStats, translate, unwrap } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import {
  applyFilletWithFallback,
  findBottomEdges,
} from '@/features/generation/worker/generators/cutoutBuilder';
import { hasFlatFloor } from '@/features/generation/worker/generators/cutoutGroupFloor';

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

const RADIUS = 2.3;

interface Rectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

function member({ x, y, width, depth }: Rectangle, radius: number): Shape3D {
  const block = box(width, depth, 5, { at: [0, 0, 2.5] });
  const bounds = { minX: -width / 2, maxX: width / 2, minY: -depth / 2, maxY: depth / 2 };
  const rounded = applyFilletWithFallback(block, findBottomEdges(block, 0, bounds), radius);
  return translate(rounded, [x, y, 0]);
}

function isFlat(rectangles: readonly Rectangle[]): boolean {
  const union = (radius: number): Shape3D =>
    unwrap(fuseAll(rectangles.map((r) => member(r, radius) as ValidSolid)));
  const bounds = rectangles.map((r) => getBounds(member(r, 0)));
  return hasFlatFloor(union(RADIUS), union(0), bounds, RADIUS);
}

describe('hasFlatFloor', () => {
  it.each([
    { overlap: 1, flat: false },
    { overlap: 2 * RADIUS - 2, flat: false },
    { overlap: 2 * RADIUS + 0.1, flat: true },
  ])('is $flat for rectangles in line that overlap by $overlap mm', ({ overlap, flat }) => {
    const first = { x: 0, y: 0, width: 16, depth: 12 };
    expect(isFlat([first, { ...first, x: 16 - overlap }])).toBe(flat);
  });

  it('is true for rectangles that cross', () => {
    expect(
      isFlat([
        { x: 0, y: 0, width: 25, depth: 12 },
        { x: 0, y: 0, width: 12, depth: 25 },
      ])
    ).toBe(true);
  });

  it.each([8, 10.5])('is false for rectangles that meet at a corner, offset by %s mm', (y) => {
    expect(
      isFlat([
        { x: 0, y: 0, width: 16, depth: 12 },
        { x: 15, y, width: 16, depth: 12 },
      ])
    ).toBe(false);
  });

  it('releases the shape handles that it makes to compare floor faces', () => {
    const blocks = [0, 10].map((x) => box(10, 10, 5, { at: [x, 0, 2.5] }));
    const floor = unwrap(fuseAll(blocks, { simplify: false }));
    const bounds = blocks.map((block) => getBounds(block));
    hasFlatFloor(floor, floor, bounds, RADIUS);

    const before = getDisposalStats().liveHandles;
    hasFlatFloor(floor, floor, bounds, RADIUS);
    expect(getDisposalStats().liveHandles).toBe(before);
  });
});
