import { describe, it, expect } from 'vitest';
import type { Cutout } from '@/features/bin-designer/types';
import type { Bounds } from './geometryCore';
import { findGapGuides, gapPull, spacingOf, type Spacing } from './equalGaps';

const cutout = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'still',
  shape: 'rectangle',
  x: 0,
  y: 10,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

/** A 100 × 80 bin holding shapes 10 mm deep at y 10, each at its own x and width. */
const row = (...spans: (readonly [number, number])[]): Spacing =>
  spacingOf(
    spans.map(([x, width], i) => cutout({ id: `s${i}`, x, width })),
    100,
    80
  );

/** A 10 × 10 selection at `x`, in the same row as `row`'s shapes. */
const at = (x: number): Bounds => ({ minX: x, minY: 10, maxX: x + 10, maxY: 20 });

describe('spacingOf', () => {
  it('takes every copy of a repeat and leaves hidden shapes out', () => {
    const repeated = cutout({
      array: {
        mode: 'grid',
        cols: 2,
        rows: 1,
        pitchX: 20,
        pitchY: 20,
        count: 2,
        radius: 20,
        startAngle: 0,
        rotateToCenter: false,
      },
    });
    const hidden = cutout({ id: 'hidden', x: 50, hidden: true });
    expect(spacingOf([repeated, hidden], 100, 80).boxes.map((b) => b.minX)).toEqual([0, 20]);
  });
});

describe('gapPull', () => {
  it('centres the selection between its two neighbours', () => {
    // Neighbours end at 20 and start at 60, so the centre spot is 35.
    expect(gapPull(at(33.6), row([10, 10], [60, 10]), 'x', 2)).toBeCloseTo(1.4, 9);
  });

  it('matches a space between two neighbours in the row', () => {
    // 10 mm lies between the shapes at 10 and 30, so the spot is 40 + 10.
    expect(gapPull(at(51), row([10, 10], [30, 10]), 'x', 1.5)).toBeCloseTo(-1, 9);
  });

  it('counts a wall as a neighbour', () => {
    // The shape at 70 to 90 sits 10 mm from the far wall, so the spot is 10 from the near one.
    expect(gapPull(at(9.2), row([70, 20]), 'x', 1)).toBeCloseTo(0.8, 9);
  });

  it('ignores shapes outside the selection row', () => {
    const elsewhere = spacingOf(
      [cutout({ id: 'a', x: 10, y: 50 }), cutout({ id: 'b', x: 30, y: 50 })],
      100,
      80
    );
    expect(gapPull(at(51), elsewhere, 'x', 1.5)).toBeNull();
  });

  it('never pulls the selection into a neighbour', () => {
    // The 1.2 mm space between the first two shapes would put the selection's
    // far edge 1.2 mm from the shape at 41, so its near edge at 29.8, inside
    // the shape that ends at 30. The centre spot (30.5) is the one left.
    const spacing = row([15, 8.8], [25, 5], [41, 10]);
    expect(gapPull(at(30), spacing, 'x', 1)).toBeCloseTo(0.5, 9);
  });

  it('never snaps onto a shape the selection already covers', () => {
    // The selection at 34.5 to 44.5 covers the shape at 37 to 38, so the
    // centre spot at 35 between 20 and 60 is no even spacing.
    expect(gapPull(at(34.5), row([10, 10], [37, 1], [60, 10]), 'x', 1)).toBeNull();
  });

  it('finds nothing out of reach', () => {
    // The closest spot is 30, where the selection sits 10 mm from its neighbour, as the first shape does from the wall.
    expect(gapPull(at(27), row([10, 10], [60, 10]), 'x', 1)).toBeNull();
  });
});

describe('findGapGuides', () => {
  it('marks both spaces of a selection centred between its neighbours', () => {
    const guides = findGapGuides(at(35), row([10, 10], [60, 10]));
    expect(guides).toEqual([
      { axis: 'x', state: 'gap', from: 20, to: 35, at: 15 },
      { axis: 'x', state: 'gap', from: 45, to: 60, at: 15 },
    ]);
  });

  it('marks the selection space and every space it matches in the row, walls included', () => {
    // 10 mm from the wall to the first shape, between the shapes, and from the second shape to the selection.
    const guides = findGapGuides(at(50), row([10, 10], [30, 10]));
    expect(guides).toHaveLength(3);
    expect(guides).toEqual(
      expect.arrayContaining([
        { axis: 'x', state: 'gap', from: 0, to: 10, at: 15 },
        { axis: 'x', state: 'gap', from: 20, to: 30, at: 15 },
        { axis: 'x', state: 'gap', from: 40, to: 50, at: 15 },
      ])
    );
  });

  it('marks nothing while the selection covers a shape in its row', () => {
    expect(findGapGuides(at(35), row([10, 10], [37, 1], [60, 10]))).toEqual([]);
  });

  it('marks equal spaces at the same place along the row in each of its lanes', () => {
    // Two pairs, one above the other, both overlap the 10 to 30 deep selection.
    const spacing = spacingOf(
      [
        cutout({ id: 'a', x: 10, y: 10, depth: 5 }),
        cutout({ id: 'b', x: 30, y: 10, depth: 5 }),
        cutout({ id: 'c', x: 10, y: 22, depth: 5 }),
        cutout({ id: 'd', x: 30, y: 22, depth: 5 }),
      ],
      100,
      80
    );
    const tall: Bounds = { minX: 50, minY: 10, maxX: 60, maxY: 30 };
    const between = findGapGuides(tall, spacing).filter((g) => g.from === 20 && g.to === 30);
    expect(between.map((g) => g.at)).toEqual([12.5, 24.5]);
  });

  it('marks nothing when no two spaces match', () => {
    expect(findGapGuides(at(47), row([10, 10], [30, 10]))).toEqual([]);
  });
});
