import { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { LayerMarks } from './layerMarks';
import { SnowCover } from './snowCover';
import type { SnowHeights, SnowMark } from './snowCover';

/** Two points on a floor at 6 mm, and one tucked into the wall beside the first. */
const POSITION = Float32Array.of(1, 1, 6, 3, 1, 6, 0, 1, 6);
const heightsOf = (): SnowHeights => ({
  grid: { cell: 1, nx: 5, ny: 3, ox: 0, oy: 0 },
  top: new Float32Array(15).fill(6),
  depth: new Float32Array(15).fill(2),
  late: new Float32Array(15),
  melted: new Float32Array(15),
  lack: new Float32Array(15),
  cells: Uint32Array.of(6, 8, 6),
  loose: 1,
});
const ON_FIRST: SnowMark = {
  surface: Float32Array.of(0.5, 0, 6, 1.5, 0, 6, 1, 3, 6),
  liftMm: 0,
  color: '#fff',
  melts: false,
};

function marksOf() {
  const geometry = new BufferGeometry();
  const heights = heightsOf();
  const marks = new LayerMarks(geometry, heights, POSITION);
  const cover = new SnowCover();
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.05) marks.advance(cover, 0.05);
  };
  const shown = (): readonly number[] => Array.from(geometry.getAttribute('aMark').array);
  return { marks, cover, run, shown, melted: heights.melted };
}

describe('LayerMarks', () => {
  it('tints the snow on a part, also where it is tucked into a wall', () => {
    const { cover, run, shown } = marksOf();
    cover.mark({}, ON_FIRST);
    run(0.5);
    expect(shown()).toEqual([1, 0, 0, 0, 1, 0]);
  });

  it('melts it for a selected part, and brings it back more slowly', () => {
    const { cover, run, shown } = marksOf();
    const release = cover.mark({}, { ...ON_FIRST, melts: true });
    run(0.6);
    expect(shown()).toEqual([0, 1, 0, 0, 0, 1]);
    release();
    run(0.6);
    expect(shown()[1]).toBeGreaterThan(0.5);
    run(3);
    expect(shown()).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('tells a pointer how much is melted at each moment', () => {
    const { cover, run, shown, melted } = marksOf();
    cover.mark({}, { ...ON_FIRST, melts: true });
    run(0.2);
    expect(melted[6]).toBeGreaterThan(0.2);
    expect(melted[6]).toBeLessThan(0.8);
    expect(melted[6]).toBe(shown()[1]);
    expect(melted[8]).toBe(0);
  });

  it('rests while no mark changes', () => {
    const { marks, cover } = marksOf();
    expect(marks.advance(cover, 0.05)).toBe(false);
    cover.mark({}, ON_FIRST);
    expect(marks.advance(cover, 0.05)).toBe(true);
    for (let i = 0; i < 10; i++) marks.advance(cover, 0.05);
    expect(marks.advance(cover, 0.05)).toBe(false);
  });
});
