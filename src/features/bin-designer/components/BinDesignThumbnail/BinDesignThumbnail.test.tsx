import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { BinDesignThumbnail } from './BinDesignThumbnail';

const SIZE = 100;

function draw(over: Partial<BinParams> = {}): { box: DOMRect; walls: number } {
  const { container } = render(
    <BinDesignThumbnail params={{ ...DEFAULT_BIN_PARAMS, ...over }} size={SIZE} />
  );
  const points = [...container.querySelectorAll('polygon')].flatMap((polygon) =>
    (polygon.getAttribute('points') ?? '').split(' ').map((point) => point.split(',').map(Number))
  );
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return {
    box: new DOMRect(x, y, Math.max(...xs) - x, Math.max(...ys) - y),
    walls: points.length / 4,
  };
}
const grid = (cols: number, rows: number, cells: number[]): BinParams['compartments'] => ({
  ...DEFAULT_BIN_PARAMS.compartments,
  cols,
  rows,
  cells,
});

describe('BinDesignThumbnail', () => {
  it.each([
    [1, 1, 3],
    [2, 6, 5],
    [6, 1, 2],
    [1, 1, 20],
    [16, 16, 2],
  ])('draws a %i×%i×%iu bin whole and in the middle', (width, depth, height) => {
    const { box } = draw({ width, depth, height });
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(SIZE);
    expect(box.bottom).toBeLessThanOrEqual(SIZE);
    expect(Math.max(box.width, box.height)).toBeCloseTo(SIZE - 2, 1);
    expect((box.left + box.right) / 2).toBeCloseTo(SIZE / 2, 1);
    expect((box.top + box.bottom) / 2).toBeCloseTo(SIZE / 2, 1);
  });

  it('draws the height in the scale of the footprint', () => {
    // 6 height units of 7 mm are as tall as one 42 mm cell is wide: a cube.
    const { box } = draw({ width: 1, depth: 1, height: 6 });
    expect(box.width / box.height).toBeCloseTo(Math.cos(Math.PI / 6), 2);
  });

  it('draws a wall between two compartments, and none inside a merged one', () => {
    const plain = draw().walls;
    expect(draw({ compartments: grid(2, 2, [0, 1, 2, 3]) }).walls).toBe(plain + 4);
    expect(draw({ compartments: grid(2, 2, [0, 0, 1, 1]) }).walls).toBe(plain + 2);
  });

  it('takes a class', () => {
    const { container } = render(
      <BinDesignThumbnail params={DEFAULT_BIN_PARAMS} className="custom-class" />
    );
    expect(container.querySelector('svg')).toHaveClass('custom-class');
  });
});
