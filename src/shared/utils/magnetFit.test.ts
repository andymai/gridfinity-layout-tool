import { describe, expect, it } from 'vitest';
import {
  clearanceRange,
  diameterBetweenRibs,
  joinMagnetFit,
  splitMagnetHole,
  withClearance,
  withMagnet,
} from './magnetFit';

const BIN_HOLE = { min: 4, max: 10 };

describe('splitMagnetHole', () => {
  it.each([
    [6.5, 6, 0.5],
    [6, 6, 0],
    [6.15, 6, 0.15],
    [5.9, 5, 0.9],
    [10, 10, 0],
    [0.5, 0.5, 0],
  ])('reads a %s mm hole without a clearance as %s + %s', (hole, magnet, clearance) => {
    expect(splitMagnetHole(hole)).toEqual({ magnet, clearance });
  });

  it('keeps a stored clearance over the implied one', () => {
    expect(splitMagnetHole(6.85, 0.5)).toEqual({ magnet: 6.35, clearance: 0.5 });
    expect(splitMagnetHole(6.5, 0)).toEqual({ magnet: 6.5, clearance: 0 });
  });

  it('ignores a clearance that leaves no magnet', () => {
    expect(splitMagnetHole(6.5, 7)).toEqual({ magnet: 6, clearance: 0.5 });
  });
});

describe('joinMagnetFit', () => {
  it('leaves out the clearance that the hole implies', () => {
    expect(joinMagnetFit({ magnet: 6, clearance: 0.5 })).toEqual({
      hole: 6.5,
      clearance: undefined,
    });
  });

  it('stores a clearance that the hole does not imply', () => {
    expect(joinMagnetFit({ magnet: 6.35, clearance: 0.5 })).toEqual({ hole: 6.85, clearance: 0.5 });
  });

  it('comes back as the same magnet and clearance for each step', () => {
    for (let magnet = 80; magnet <= 200; magnet++) {
      for (let gap = 0; gap <= 20; gap++) {
        const fit = { magnet: magnet / 20, clearance: gap / 20 };
        const stored = joinMagnetFit(fit);
        expect(splitMagnetHole(stored.hole, stored.clearance)).toEqual(fit);
      }
    }
  });
});

describe('limits', () => {
  it('keeps the hole, not the magnet, inside the limits', () => {
    const fit = { magnet: 6, clearance: 0.5 };
    expect(withMagnet(fit, 100, BIN_HOLE)).toEqual({ magnet: 9.5, clearance: 0.5 });
    expect(withClearance({ magnet: 9.8, clearance: 0 }, 1, BIN_HOLE).clearance).toBe(0.2);
    expect(withClearance({ magnet: 3.5, clearance: 0.5 }, 0, BIN_HOLE).clearance).toBe(0.5);
  });

  it('caps the clearance at 1 mm', () => {
    expect(clearanceRange(6, BIN_HOLE)).toEqual({ min: 0, max: 1 });
  });
});

it('takes 0.6 mm off the hole between crush ribs', () => {
  expect(diameterBetweenRibs(6.5)).toBe(5.9);
});

describe('the smallest baseplate hole', () => {
  it('keeps a magnet in it at the widest clearance', () => {
    const smallest = withMagnet({ magnet: 6, clearance: 1 }, 0, { min: 1, max: 20 });
    expect(smallest.magnet).toBeGreaterThan(0);
    const { hole, clearance } = joinMagnetFit(smallest);
    expect(splitMagnetHole(hole, clearance)).toEqual(smallest);
  });
});
