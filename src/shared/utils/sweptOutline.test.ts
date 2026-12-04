import { describe, it, expect } from 'vitest';
import type { OutlinePiece, OutlinePoint } from './sweptOutline';
import {
  counterClockwise,
  crossesItself,
  pairedRuns,
  runsPair,
  sweepRuns,
  sweptOutline,
} from './sweptOutline';

const pieces = (ring: readonly OutlinePoint[]): OutlinePiece[] =>
  ring.map((from, i) => ({ from, to: ring[(i + 1) % ring.length] }));

const rect = (w: number, h: number): OutlinePoint[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

const area = (ring: readonly OutlinePoint[]): number =>
  ring.reduce((sum, a, i) => {
    const b = ring[(i + 1) % ring.length];
    return sum + (a.x * b.y - b.x * a.y) / 2;
  }, 0);

/** A C open on +X: a 2 mm slot cut 8 mm into a 10 mm square. */
const slotted = (gap: number): OutlinePoint[] => [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 5 - gap / 2 },
  { x: 2, y: 5 - gap / 2 },
  { x: 2, y: 5 + gap / 2 },
  { x: 10, y: 5 + gap / 2 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

describe('sweepRuns', () => {
  it('splits a rectangle into the side that moves and the side that stays', () => {
    const runs = sweepRuns(pieces(rect(10, 4)), 1);
    expect(runs?.map((run) => [run.moves, run.pieces.length])).toEqual(
      expect.arrayContaining([
        [true, 1],
        [false, 1],
      ])
    );
    expect(runs).toHaveLength(2);
  });

  it('keeps a piece along Y that sits inside a run', () => {
    const notch: OutlinePoint[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 6, y: 4 },
      { x: 6, y: 6 },
      { x: 0, y: 6 },
    ];
    const runs = sweepRuns(pieces(notch), 1);
    expect(runs?.find((run) => run.moves)?.pieces).toHaveLength(3);
  });

  it('has nothing to split in an outline that never crosses X', () => {
    expect(
      sweepRuns(
        pieces([
          { x: 0, y: 0 },
          { x: 0, y: 1 },
        ]),
        1
      )
    ).toBeNull();
  });
});

describe('sweptOutline', () => {
  it('lengthens a rectangle along the sweep', () => {
    const swept = sweptOutline(rect(10, 4), 3);
    expect(swept && Math.max(...swept.map((p) => p.y))).toBeCloseTo(7, 9);
    expect(swept && Math.min(...swept.map((p) => p.y))).toBeCloseTo(0, 9);
    expect(swept && area(swept)).toBeCloseTo(70, 9);
  });

  it('sweeps the other way for a negative sweep', () => {
    const swept = sweptOutline(rect(10, 4), -3);
    expect(swept && Math.min(...swept.map((p) => p.y))).toBeCloseTo(-3, 9);
  });

  it('adds the sweep times the width to a hexagon, with no fin at its points', () => {
    const hexagon = [0, 1, 2, 3, 4, 5].map((k) => ({
      x: 10 * Math.cos((k * Math.PI) / 3),
      y: 10 * Math.sin((k * Math.PI) / 3),
    }));
    const swept = sweptOutline(hexagon, 2);
    expect(swept && area(swept)).toBeCloseTo(area(hexagon) + 2 * 20, 9);
    expect(swept?.filter((p) => Math.abs(Math.abs(p.x) - 10) < 1e-9)).toHaveLength(4);
  });

  it('returns the ring counter-clockwise when there is no sweep', () => {
    const swept = sweptOutline([...rect(10, 4)].reverse(), 0);
    expect(swept && area(swept)).toBeCloseTo(40, 9);
  });

  it('is null when the sweep closes a gap across Y', () => {
    expect(sweptOutline(slotted(2), 1.5)).not.toBeNull();
    expect(sweptOutline(slotted(2), 2)).toBeNull();
    expect(sweptOutline(slotted(2), 3)).toBeNull();
  });
});

describe('crossesItself', () => {
  it('finds a bow tie and passes a square', () => {
    expect(crossesItself(rect(4, 4))).toBe(false);
    expect(
      crossesItself([
        { x: 0, y: 0 },
        { x: 4, y: 4 },
        { x: 4, y: 0 },
        { x: 0, y: 4 },
      ])
    ).toBe(true);
  });
});

describe('pairedRuns', () => {
  it('turns the runs of one slice to pair with those of another', () => {
    const sharp = sweepRuns(pieces(rect(10, 4)), 1);
    const turned = sweepRuns(
      pieces(counterClockwise([...rect(10, 4).slice(2), ...rect(10, 4).slice(0, 2)])),
      1
    );
    expect(sharp && turned && pairedRuns(turned, sharp)?.map((run) => run.moves)).toEqual(
      sharp?.map((run) => run.moves)
    );
  });

  it('is null when the slices split into different runs', () => {
    const square = sweepRuns(pieces(rect(10, 10)), 1);
    const slot = sweepRuns(pieces(slotted(4)), 1);
    expect(square && slot && pairedRuns(slot, square)).toBeNull();
  });
});

describe('runsPair', () => {
  it('pairs a slot with its grown rim, and not with a square', () => {
    const rim: OutlinePoint[] = [
      { x: -1, y: -1 },
      { x: 11, y: -1 },
      { x: 11, y: 4 },
      { x: 3, y: 4 },
      { x: 3, y: 6 },
      { x: 11, y: 6 },
      { x: 11, y: 11 },
      { x: -1, y: 11 },
    ];
    expect(runsPair(slotted(4), rim, 1)).toBe(true);
    expect(runsPair(slotted(4), rect(12, 12), 1)).toBe(false);
  });
});
