import { afterEach, describe, expect, it, vi } from 'vitest';
import polygonClipping from 'polygon-clipping';
import type { PathPoint } from '@/features/bin-designer/types';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { polygonArea } from '@/shared/utils/polygon';
import { contactGap, ringContacts, type RingContacts } from './touchingIslands';

const SIZE = 100;
const GAP = contactGap(SIZE);

const path = (...corners: [x: number, y: number][]): PathPoint[] =>
  corners.map(([x, y]) => ({ x, y, handleIn: null, handleOut: null, symmetric: false }));

const box = (x: number, y: number, width: number, depth: number): PathPoint[] =>
  path([x, y], [x + width, y], [x + width, y + depth], [x, y + depth]);

const contactsOf = (...paths: PathPoint[][]): RingContacts =>
  ringContacts(
    paths,
    paths.map((p) => flattenPath(p, GAP / 2)),
    GAP
  );

/** A box on the lower edge, with `count` more points along that edge. */
const detailedBox = (size: number, count: number): PathPoint[] => {
  const width = size / 5;
  const edge = Array.from({ length: count }, (_, i): [number, number] => [
    2 * width + (width * i) / count,
    0,
  ]);
  return path(...edge, [3 * width, 0], [3 * width, width], [2 * width, width]);
};

const areaOf = (points: readonly PathPoint[]): number =>
  polygonArea(flattenPath([...points], GAP / 2));

const OUTLINE = box(0, 0, SIZE, SIZE);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('contactGap', () => {
  it('grows with the drawing', () => {
    expect(contactGap(200)).toBeCloseTo(2 * contactGap(100), 12);
  });
});

describe('ringContacts', () => {
  it.each([
    ['clear of the edge', box(40, 40, 20, 20), false, false],
    ['on the edge', box(40, 0, 20, 20), false, true],
    ['outside', box(140, 40, 20, 20), true, false],
    ['outside, but on the edge', box(SIZE, 40, 20, 20), false, true],
  ])('places a ring %s', (_name, ring, outside, touch) => {
    const contacts = contactsOf(OUTLINE, ring);
    expect(contacts.startsOutside(1, 0)).toBe(outside);
    expect(contacts.touch(1, 0)).toBe(touch);
    expect(contacts.touch(0, 1)).toBe(touch);
  });

  it.each([
    ['a ring inside that shares an edge', box(40, 0, 20, 20), true],
    ['a ring outside that shares an edge', box(40, -20, 20, 20), false],
    ['a ring that crosses the edge', box(40, -10, 20, 20), false],
    ['the same ring again', OUTLINE, false],
    ['a ring that crosses itself', path([40, 0], [60, 20], [60, 0], [40, 20]), false],
  ])('answers for %s whether it lies within', (_name, ring, within) => {
    expect(contactsOf(OUTLINE, ring).liesWithin(1, 0)).toBe(within);
  });

  it('has no notch for an island that stands clear', () => {
    const contacts = contactsOf(OUTLINE, box(40, 40, 20, 20));
    expect(contacts.notch(0, [1])).toBeNull();
    expect(contacts.gaveUp()).toBe(false);
  });

  it('cuts an island at the edge out, and names the one that stands clear', () => {
    const pieces = contactsOf(OUTLINE, box(40, 0, 20, 20), box(40, 60, 20, 20)).notch(0, [1, 2]);
    expect(pieces).toHaveLength(1);
    expect(pieces?.[0].clear).toEqual([2]);
    expect(pieces?.[0].holes ?? []).toHaveLength(0);
    expect(areaOf(pieces?.[0].path ?? [])).toBeCloseTo(SIZE * SIZE - 400, 0);
  });

  it('gives a piece for each side of an island that runs from edge to edge', () => {
    const pieces = contactsOf(OUTLINE, box(0, 40, SIZE, 20)).notch(0, [1]) ?? [];
    expect(pieces.map((piece) => Math.round(areaOf(piece.path)))).toEqual([4000, 4000]);
  });

  it('gives up for good when a boolean throws', () => {
    vi.spyOn(polygonClipping, 'difference').mockImplementation(() => {
      throw new Error('no output ring');
    });
    const contacts = contactsOf(OUTLINE, box(40, 0, 20, 20));
    expect(contacts.notch(0, [1])).toBeNull();
    expect(contacts.gaveUp()).toBe(true);
    vi.restoreAllMocks();
    expect(contacts.notch(0, [1])).toBeNull();
    expect(contacts.liesWithin(1, 0)).toBe(false);
  });

  it('gives up before a boolean that would take too many points', () => {
    const difference = vi.spyOn(polygonClipping, 'difference');
    const size = 100_000;
    const island = detailedBox(size, 120_000);
    const rings = [box(0, 0, size, size), island, island];
    const contacts = ringContacts(rings, rings, contactGap(size));
    expect(contacts.notch(0, [1, 2])).toBeNull();
    expect(contacts.gaveUp()).toBe(true);
    expect(difference).not.toHaveBeenCalled();
  });
});
