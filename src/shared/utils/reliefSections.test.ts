import { describe, expect, it } from 'vitest';
import { applySection, type ReliefSection } from './reliefSections';

const LATTICE = { left: -10, front: 0, rx: 2, ry: 2, columns: 10, rows: 10 };

function keptBy(section: ReliefSection): string[] {
  const { columns, rows } = LATTICE;
  const kept = new Uint8Array((columns + 1) * (rows + 1));
  for (let q = 1; q < rows; q++) {
    for (let p = 2 - (q % 2); p < columns; p += 2) kept[q * (columns + 1) + p] = 1;
  }
  applySection(kept, LATTICE, section);
  return [...kept].flatMap((on, i) => {
    const [p, q] = [i % (columns + 1), Math.floor(i / (columns + 1))];
    return on === 1 ? [`${LATTICE.left + p * LATTICE.rx},${LATTICE.front + q * LATTICE.ry}`] : [];
  });
}

const outline = (...ring: readonly (readonly [number, number])[]): number[] =>
  ring.flatMap((a, i) => [...a, ...ring[(i + 1) % ring.length]]);

const box = (x0: number, y0: number, x1: number, y1: number): number[] =>
  outline([x0, y0], [x1, y0], [x1, y1], [x0, y1]);

describe('applySection', () => {
  it('keeps the squares that fit in the material, up to its border', () => {
    const edges = box(-7, 1, 7, 11);
    expect(keptBy({ edges, solid: true, gapMm: 1 })).toEqual([
      '-2,4',
      '2,4',
      '-4,6',
      '0,6',
      '4,6',
      '-2,8',
      '2,8',
    ]);
    expect(keptBy({ edges, solid: true, gapMm: 1.2 })).toEqual(['0,6']);
  });

  it('keeps clear of a hole in the material', () => {
    const wall = box(-11, -1, 11, 21);
    const plain = keptBy({ edges: wall, solid: true, gapMm: 0 });
    const holed = keptBy({ edges: [...wall, ...box(-1, 9, 1, 11)], solid: true, gapMm: 1 });
    expect(plain.filter((square) => !holed.includes(square))).toEqual([
      '-2,8',
      '2,8',
      '0,10',
      '-2,12',
      '2,12',
    ]);
  });

  it('measures a slope square to it', () => {
    const slope = outline([-10, 0], [10, 0], [10, 20], [-10, 0]);
    const kept = keptBy({ edges: slope, solid: true, gapMm: 1 });
    // The corner of a square on the row beside the slope lies 1.41 mm from it.
    expect(kept).toContain('0,6');
    expect(kept).not.toContain('0,8');
    expect(keptBy({ edges: slope, solid: true, gapMm: 1.5 })).not.toContain('0,6');
  });

  it('clears every square when an empty section must hold material', () => {
    expect(keptBy({ edges: [], solid: true, gapMm: 1 })).toEqual([]);
  });

  it('clears only what stands out where the plane must be empty', () => {
    const all = keptBy({ edges: [], solid: false, gapMm: 1 });
    const beside = keptBy({ edges: box(-1, 9, 1, 11), solid: false, gapMm: 1 });
    expect(all.length - beside.length).toBe(5);
  });

  it('reads a row through the corners of an outline once', () => {
    const lozenge = outline([-9, 10], [0, 1], [9, 10], [0, 19]);
    const kept = keptBy({ edges: lozenge, solid: true, gapMm: 0 });
    expect(kept).toContain('-4,10');
    expect(kept).not.toContain('-8,10');
    expect(kept).not.toContain('-8,2');
  });
});
