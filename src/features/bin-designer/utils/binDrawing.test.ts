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
