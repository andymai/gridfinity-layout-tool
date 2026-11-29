import { describe, it, expect } from 'vitest';
import type { Cutout } from '@/features/bin-designer/types';
import type { MeshAsset } from '@/shared/generation/meshAsset';
import { ghostPocketMarks } from './ghostPocketMarks';

const pocket = (id: string, overrides: Partial<Cutout> = {}): Cutout => ({
  id,
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 20,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

const xs = (ring: readonly { x: number }[]) => ring.map((p) => p.x);
const ys = (ring: readonly { y: number }[]) => ring.map((p) => p.y);

describe('ghostPocketMarks', () => {
  const board = [pocket('a'), pocket('b', { x: 50 })];

  it('draws an added pocket where it would land', () => {
    const marks = ghostPocketMarks(
      { target: 'bin', added: [pocket('new', { x: 70, y: 40 })], moved: [], removed: [] },
      board
    );
    expect(marks?.arriving).toHaveLength(1);
    const [outline] = marks?.arriving[0] ?? [];
    expect(Math.min(...xs(outline))).toBeCloseTo(70);
    expect(Math.max(...ys(outline))).toBeCloseTo(50);
    expect(marks?.moves).toEqual([]);
    expect(marks?.leaving).toEqual([]);
  });

  it('draws a moved pocket at its destination with its way from where it stands', () => {
    const marks = ghostPocketMarks(
      { target: 'bin', added: [], moved: [pocket('a', { x: 10, y: 60 })], removed: [] },
      board
    );
    const [outline] = marks?.arriving[0] ?? [];
    expect(Math.min(...ys(outline))).toBeCloseTo(60);
    expect(marks?.moves).toHaveLength(1);
    expect(marks?.moves[0].from.x).toBeCloseTo(20);
    expect(marks?.moves[0].from.y).toBeCloseTo(15);
    expect(marks?.moves[0].to.y).toBeCloseTo(65);
  });

  it('draws no way for a pocket turned in place', () => {
    const marks = ghostPocketMarks(
      { target: 'bin', added: [], moved: [pocket('a', { rotation: 90 })], removed: [] },
      board
    );
    expect(marks?.arriving).toHaveLength(1);
    expect(marks?.moves).toEqual([]);
  });

  it('strikes a removed pocket through, corner to corner', () => {
    const marks = ghostPocketMarks({ target: 'bin', added: [], moved: [], removed: ['b'] }, board);
    expect(marks?.leaving).toHaveLength(1);
    expect(marks?.strikes[0].from.x).toBeCloseTo(50);
    expect(marks?.strikes[0].from.y).toBeCloseTo(10);
    expect(marks?.strikes[0].to.x).toBeCloseTo(70);
    expect(marks?.strikes[0].to.y).toBeCloseTo(20);
  });

  it('draws every copy of a repeated pocket', () => {
    const array = {
      mode: 'grid' as const,
      cols: 3,
      rows: 1,
      pitchX: 25,
      pitchY: 0,
      count: 3,
      radius: 0,
      startAngle: 0,
      rotateToCenter: false,
    };
    const marks = ghostPocketMarks(
      { target: 'bin', added: [pocket('row', { array })], moved: [], removed: [] },
      board
    );
    expect(marks?.arriving).toHaveLength(3);
  });

  it('draws each part of a mesh imprint as a shape of its own, never as an island', () => {
    // Two separate parts, side by side in the asset's 20 × 10 frame.
    const asset: MeshAsset = {
      name: 'pliers',
      data: '',
      triangleCount: 0,
      sizeMm: { x: 20, y: 10, z: 5 },
      outlines: [
        [
          { x: 0, y: 0 },
          { x: 8, y: 0 },
          { x: 8, y: 10 },
          { x: 0, y: 10 },
        ],
        [
          { x: 12, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 10 },
          { x: 12, y: 10 },
        ],
      ],
    };
    const mesh = pocket('m', {
      shape: 'mesh',
      meshId: 'pliers',
      x: 30,
      y: 30,
      width: 20,
      depth: 10,
    });
    const marks = ghostPocketMarks(
      { target: 'bin', added: [], moved: [{ ...mesh, x: 60 }], removed: ['m'] },
      [mesh],
      { pliers: asset }
    );
    expect(marks?.arriving).toHaveLength(2);
    expect(marks?.arriving.every((shape) => shape.length === 1)).toBe(true);
    expect(marks?.leaving).toHaveLength(2);
    // The way and the strike span both parts.
    expect(marks?.moves[0].from.x).toBeCloseTo(40);
    expect(marks?.strikes[0].to.x).toBeCloseTo(50);
  });

  it('draws nothing for ids no longer on the board', () => {
    expect(
      ghostPocketMarks({ target: 'bin', added: [], moved: [], removed: ['gone'] }, board)
    ).toBeNull();
    const marks = ghostPocketMarks(
      { target: 'bin', added: [], moved: [pocket('gone', { x: 80 })], removed: [] },
      board
    );
    expect(marks?.arriving).toHaveLength(1);
    expect(marks?.moves).toEqual([]);
  });
});
