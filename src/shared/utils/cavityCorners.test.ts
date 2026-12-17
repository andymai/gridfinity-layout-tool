import { describe, expect, it } from 'vitest';
import type { CompartmentConfig, DividerOverride } from '@/shared/types/bin';
import { cavityCorners, cavityExtents, fourSidedCavities } from '@/shared/utils/cavityCorners';
import { buildOverrideLookup } from '@/shared/utils/dividerOverrides';

const grid = (config: Partial<CompartmentConfig>): CompartmentConfig => ({
  cols: 1,
  rows: 1,
  cells: [0],
  thickness: 1.2,
  ...config,
});
const quarters = (...dividerOverrides: DividerOverride[]): CompartmentConfig =>
  grid({ cols: 2, rows: 2, cells: [0, 1, 2, 3], dividerOverrides });

const offset = (
  compartmentA: number,
  compartmentB: number,
  offsetStart: number,
  offsetEnd: number
): DividerOverride => ({ compartmentA, compartmentB, offsetStart, offsetEnd });

describe('cavityCorners', () => {
  type Point = [number, number];
  const corners = (config: CompartmentConfig, id: number) => {
    const found = cavityCorners(config, 40, 40, id, buildOverrideLookup(config.dividerOverrides));
    if (!found) throw new Error(`no compartment ${id}`);
    return found;
  };
  const distance = ([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number =>
    Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay);

  it('leaves a divider as thick as set, square to it, whatever the angles that meet', () => {
    const quarters = grid({
      cols: 2,
      rows: 2,
      cells: [0, 1, 2, 3],
      dividerOverrides: [
        offset(0, 1, -9, 5),
        offset(2, 3, 5, -4),
        offset(0, 2, 6, -2),
        offset(1, 3, -2, 8),
      ],
    });
    const [a, b, c, d] = [0, 1, 2, 3].map((id) => corners(quarters, id));
    for (const [point, from, to] of [
      [b.bl, a.br, a.tr],
      [b.tl, a.br, a.tr],
      [d.bl, c.br, c.tr],
      [d.tl, c.br, c.tr],
      [c.bl, a.tl, a.tr],
      [c.br, a.tl, a.tr],
      [d.bl, b.tl, b.tr],
      [d.br, b.tl, b.tr],
    ]) {
      expect(distance(point, from, to)).toBeCloseTo(1.2, 9);
    }
  });

  it('puts the divider on the line between its two offsets', () => {
    const halves = grid({ cols: 2, cells: [0, 1], dividerOverrides: [offset(0, 1, -9, 5)] });
    const [a, b] = [corners(halves, 0), corners(halves, 1)];
    expect((a.br[0] + b.bl[0]) / 2).toBeCloseTo(-9, 9);
    expect((a.tr[0] + b.tl[0]) / 2).toBeCloseTo(5, 9);
    expect([a.bl, a.tl, b.br, b.tr]).toEqual([
      [-20, -20],
      [-20, 20],
      [20, -20],
      [20, 20],
    ]);
  });
});

describe('fourSidedCavities', () => {
  it.each<[string, CompartmentConfig]>([
    ['a grid without moves', quarters()],
    ['one moved divider', quarters(offset(0, 1, 4, 4))],
    [
      'both dividers of one direction at their own angle',
      quarters(offset(0, 1, -5, 5), offset(2, 3, 2, -4)),
    ],
    [
      'dividers right across, angled in both directions',
      quarters(offset(0, 1, -6, 0), offset(2, 3, 0, 6), offset(0, 2, -4, 0), offset(1, 3, 0, 4)),
    ],
  ])('describes %s', (_title, config) => {
    expect(fourSidedCavities(config, 40, 40)?.size).toBe(4);
  });

  it.each<[string, CompartmentConfig]>([
    ['a compartment that is no rectangle', grid({ cols: 2, rows: 2, cells: [0, 0, 0, 1] })],
    [
      'a moved divider beside an edge with two neighbours',
      grid({ cols: 2, rows: 2, cells: [0, 1, 0, 2], dividerOverrides: [offset(0, 1, -3, -3)] }),
    ],
    ['dividers that never meet', quarters(offset(0, 1, -10, 10), offset(0, 2, -10, 10))],
    [
      'two angles that thin the corner between two cavities',
      quarters(offset(0, 1, 2.42, 4.44), offset(1, 3, 0, -2.98)),
    ],
    [
      'four angles whose cavities meet across the corner',
      quarters(offset(0, 1, -9, 5), offset(2, 3, 5, -4), offset(0, 2, 6, -2), offset(1, 3, -2, 8)),
    ],
    [
      'four angles that turn one corner of a cavity inwards',
      quarters(
        offset(0, 1, -10.525, 9.401),
        offset(2, 3, 10.113, -8.294),
        offset(0, 2, 6.345, 2.043),
        offset(1, 3, -10.381, 13.929)
      ),
    ],
  ])('leaves out %s', (_title, config) => {
    expect(fourSidedCavities(config, 40, 40)).toBeNull();
  });
});

describe('cavityExtents', () => {
  it('stops where an angled divider meets a moved one', () => {
    const config = quarters(
      offset(0, 1, -5, 5),
      offset(2, 3, 5, 15),
      offset(0, 2, 5, 5),
      offset(1, 3, 5, 5)
    );
    const corners = fourSidedCavities(config, 40, 40)?.get(1);
    if (!corners) throw new Error('no cavity');
    const { xMin, xMax } = cavityExtents(corners);
    expect(xMax - xMin).toBeCloseTo(12.13, 2);
  });
});
