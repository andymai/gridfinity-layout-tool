import { describe, expect, it } from 'vitest';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { binDrawingSvg } from './binDrawing';

const bin = (change: Partial<BinParams>): BinParams => ({ ...DEFAULT_BIN_PARAMS, ...change });
const grid = (cols: number, rows: number, cells: number[]): BinParams['compartments'] => ({
  ...DEFAULT_BIN_PARAMS.compartments,
  cols,
  rows,
  cells,
});
const walls = (svg: string): { x1: number; x2: number; y1: number; y2: number }[] =>
  [...svg.matchAll(/<line x1="([\d.]+)" x2="([\d.]+)" y1="([\d.]+)" y2="([\d.]+)"\/>/g)].map(
    (m) => ({ x1: Number(m[1]), x2: Number(m[2]), y1: Number(m[3]), y2: Number(m[4]) })
  );

describe('binDrawingSvg', () => {
  it('gives the outer size and the standing height of the default bin', () => {
    const { svg, width, height } = binDrawingSvg(DEFAULT_BIN_PARAMS);
    expect(svg).toContain('>83.5 x 83.5 mm<');
    expect(svg).toMatch(/>83\.5 x [\d.]+ mm tall</);
    expect(svg).toContain(`viewBox="0 0 ${width} ${height}"`);
    expect(walls(svg)).toHaveLength(0);
  });

  it('draws one wall for each pair of cells in different compartments', () => {
    const { svg } = binDrawingSvg(bin({ width: 3, compartments: grid(3, 2, [0, 1, 2, 3, 4, 5]) }));
    expect(walls(svg)).toHaveLength(7);
  });

  it('puts row 0 at the front, so a merged front row has its wall only at the back', () => {
    const { svg } = binDrawingSvg(bin({ compartments: grid(2, 2, [0, 0, 1, 2]) }));
    const upright = walls(svg).filter((wall) => wall.x1 === wall.x2);
    const across = walls(svg).filter((wall) => wall.y1 === wall.y2);
    expect(upright).toHaveLength(1);
    expect(across).toHaveLength(2);
    expect(Math.max(upright[0].y1, upright[0].y2)).toBeCloseTo(across[0].y1, 1);
  });

  it('draws the pockets of a solid bin and no compartment, and leaves out a hidden pocket', () => {
    const shown = createDefaultCutout('a', 'rectangle', 10, 10, 30, 20);
    const hidden = { ...createDefaultCutout('b', 'circle', 50, 50, 10, 10), hidden: true };
    const { svg } = binDrawingSvg(
      bin({
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
        compartments: grid(2, 1, [0, 1]),
        cutouts: [shown, hidden],
      })
    );
    expect(svg.match(/<polygon/g)).toHaveLength(1);
    expect(walls(svg)).toHaveLength(0);
  });

  it('keeps the front view under its label when the bin is taller than it is deep', () => {
    const { svg, height } = binDrawingSvg(bin({ width: 1, depth: 1, height: 8 }));
    const front = /<rect x="[\d.]+" y="([\d.]+)" width="41.5" height="([\d.]+)" rx="1"/.exec(svg);
    const label = />top<\/text><text x="[\d.]+" y="([\d.]+)">front</.exec(svg);
    expect(Number(label?.[1])).toBeLessThan(Number(front?.[1]));
    expect(Number(label?.[1])).toBeGreaterThan(0);
    expect(Number(front?.[1]) + Number(front?.[2])).toBeLessThan(height);
  });

  it('draws each copy of a repeated pocket, the island of a group in the body color, and other group cuts as outlines', () => {
    const solid = { ...DEFAULT_BIN_PARAMS.base, solid: true };
    const repeated = {
      ...createDefaultCutout('a', 'rectangle', 5, 5, 10, 10),
      array: {
        mode: 'grid' as const,
        cols: 3,
        rows: 1,
        pitchX: 15,
        pitchY: 15,
        count: 1,
        radius: 0,
        startAngle: 0,
        rotateToCenter: false,
      },
    };
    expect(
      binDrawingSvg(bin({ base: solid, cutouts: [repeated] })).svg.match(/<polygon/g)
    ).toHaveLength(3);
    const group = (id: string, groupOp: 'union' | 'subtract' | 'intersect') => ({
      ...createDefaultCutout(id, 'rectangle', 10, 10, 30, 30),
      groupId: 'g',
      groupOp,
    });
    const { svg } = binDrawingSvg(
      bin({
        base: solid,
        cutouts: [group('u', 'union'), group('s', 'subtract'), group('i', 'intersect')],
      })
    );
    const fills = [...svg.matchAll(/<polygon points="[^"]+" fill="([^"]+)"/g)].map((m) => m[1]);
    expect(fills).toEqual(['#fafafa', '#d4d4d8', 'none']);
  });

  it('moves a wall by the shift of its divider', () => {
    const compartments = grid(2, 1, [0, 1]);
    const plain = walls(binDrawingSvg(bin({ compartments })).svg)[0];
    const shifted = walls(
      binDrawingSvg(
        bin({
          compartments: {
            ...compartments,
            dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 5, offsetEnd: -3 }],
          },
        })
      ).svg
    )[0];
    expect(shifted.x1 - plain.x1).toBeCloseTo(5, 2);
    expect(shifted.x2 - plain.x2).toBeCloseTo(-3, 2);
    expect(shifted.y1).toBeGreaterThan(shifted.y2);
  });

  it('draws the rim of an overhang around the feet, and gives the size of the rim', () => {
    const { svg } = binDrawingSvg(
      bin({ overhang: { enabled: true, left: 0, right: 10, front: 0, back: 0 } })
    );
    expect(svg).toContain('>93.5 x 83.5 mm<');
    const feet = /<rect x="([\d.]+)" y="[\d.]+" width="83.5" height="83.5"[^>]+fill="none"/.exec(
      svg
    );
    const rim = /<rect x="([\d.]+)" y="[\d.]+" width="93.5"/.exec(svg);
    expect(Number(feet?.[1])).toBeCloseTo(Number(rim?.[1]), 2);
  });

  it('leaves a lid out of the height of the front view', () => {
    const tall = (params: BinParams): string | undefined =>
      / x ([\d.]+) mm tall</.exec(binDrawingSvg(params).svg)?.[1];
    expect(tall(bin({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } }))).toBe(
      tall(DEFAULT_BIN_PARAMS)
    );
  });

  it('marks the lip and the floor only when the bin has them', () => {
    const plain = binDrawingSvg(
      bin({ base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', stackingLip: false } })
    ).svg;
    expect(plain).not.toContain('stroke-dasharray');
    expect(binDrawingSvg(DEFAULT_BIN_PARAMS).svg).toContain('stroke-dasharray');
    expect(binDrawingSvg(DEFAULT_BIN_PARAMS).svg.match(/<line/g)?.length).toBe(
      (plain.match(/<line/g)?.length ?? 0) + 2
    );
  });
});
